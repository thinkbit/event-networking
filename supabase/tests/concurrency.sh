#!/usr/bin/env bash
# NET-06-1: two sessions accept at the same moment (real concurrent transactions, which a single
# SQL test file cannot do). Run by supabase/tests/run.sh after the SQL tests, against the same
# throwaway database ($TEST_DB, libpq variables for the connection). Prints "ok - ..." lines.
#
# Session 1 is slowed down INSIDE accept_meeting_request (a test-only trigger sleeps right after the
# meeting row is inserted, before the request rows are updated) and session 2 starts meanwhile, so
# the two transactions really overlap:
#   1. two different receivers accept two requests that share the SENDER in one slot
#      -> exactly one meeting, the other answer is NW004 (request expired), never a deadlock (40P01)
#   2. the same receiver accepts two different requests for one slot (two tabs)
#      -> exactly one meeting
#   3. an organizer books one of the people directly (no advisory lock) while the receiver accepts
#      -> the unique index still stops it: exactly one meeting, the accept answers NW001
set -euo pipefail

TEST_DB="${TEST_DB:-networking_test}"
PSQL=(psql -X -q -At -v ON_ERROR_STOP=1 -d "$TEST_DB")
HOLD=1.5 # seconds session 1 stays inside its transaction while session 2 starts
OUT="$(mktemp -d)"
cleanup() {
  rm -rf "$OUT"
  "${PSQL[@]}" -c "drop trigger if exists nw_test_delay on networking.meetings; drop function if exists public.nw_test_delay();" >/dev/null 2>&1 || true
}
trap cleanup EXIT

EVENT=e0000000-0000-4000-8000-000000000001
A01=c0000000-0000-4000-8000-000000000001 # buyer
A02=c0000000-0000-4000-8000-000000000002 # seller
A03=c0000000-0000-4000-8000-000000000003 # buyer
A04=c0000000-0000-4000-8000-000000000004 # seller
U02=b0000000-0000-4000-8000-000000000012
U04=b0000000-0000-4000-8000-000000000014

# Test-only: a session that sets nw.test_sleep waits after each meeting insert (dropped on exit).
"${PSQL[@]}" >/dev/null <<'SQL'
set client_min_messages = warning;
create or replace function public.nw_test_delay() returns trigger language plpgsql as $$
declare s text := current_setting('nw.test_sleep', true);
begin
  if coalesce(s, '') <> '' then perform pg_sleep(s::numeric); end if;
  return null;
end $$;
drop trigger if exists nw_test_delay on networking.meetings;
create trigger nw_test_delay after insert on networking.meetings for each row execute function public.nw_test_delay();
SQL

fail() { echo "not ok - $1"; exit 1; }
pass() { echo "ok - $1"; }

sql() { "${PSQL[@]}" -c "$1"; }

slot_at() { sql "select id from networking.slots where event_id = '$EVENT' and starts_at = '$1'"; }

new_request() { # from to slot -> id
  sql "insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message)
       values ('$EVENT', '$1', '$2', '$3', 'Sample concurrent request') returning id" | head -n1
}

cleanup_slot() {
  sql "delete from networking.meetings where slot_id = '$1'; delete from networking.meeting_requests where slot_id = '$1';" >/dev/null
}

# accept <user> <request> <seconds to wait after the meeting insert> <outfile>:
# one transaction that prints "RESULT ok" or "RESULT <sqlstate>".
accept() {
  "${PSQL[@]}" >"$4" 2>&1 <<SQL || true
begin;
select set_config('request.jwt.claim.sub', '$1', true);
select set_config('role', 'authenticated', true);
select set_config('nw.test_sleep', '$3', true);
do \$\$
begin
  perform networking.accept_meeting_request('$2');
  raise notice 'RESULT ok';
exception when others then
  raise notice 'RESULT %', sqlstate;
end
\$\$;
commit;
SQL
}

result() { grep -o 'RESULT .*' "$1" | head -n1 | sed 's/RESULT //'; }

scheduled_in_slot() { sql "select count(*) from networking.meetings where slot_id = '$1' and status = 'scheduled'"; }

# ---------------------------------------------------------------------------------------------
# 1. shared sender, two receivers
# ---------------------------------------------------------------------------------------------
SLOT=$(slot_at '2026-12-10 11:45+08')
cleanup_slot "$SLOT"
R1=$(new_request "$A01" "$A04" "$SLOT")
R2=$(new_request "$A01" "$A02" "$SLOT")
accept "$U04" "$R1" "$HOLD" "$OUT/1a" &
sleep 0.4
accept "$U02" "$R2" 0 "$OUT/1b"
wait
RA=$(result "$OUT/1a"); RB=$(result "$OUT/1b")
[ "$RA" = ok ] || fail "first accept should succeed, got '$RA'"
[ "$RB" = NW004 ] || fail "second accept should answer NW004 (request expired), got '$RB'"
[ "$(scheduled_in_slot "$SLOT")" = 1 ] || fail "two receivers accepting at once must produce exactly one meeting"
[ "$(sql "select count(*) from networking.meeting_participants where slot_id = '$SLOT' and attendee_id = '$A01' and status = 'scheduled'")" = 1 ] \
  || fail "the shared sender must be in exactly one meeting"
pass "two receivers accept requests of one sender in one slot: exactly one meeting, the other gets NW004 (no deadlock)"
cleanup_slot "$SLOT"

# ---------------------------------------------------------------------------------------------
# 2. same receiver, two different requests for one slot
# ---------------------------------------------------------------------------------------------
R1=$(new_request "$A01" "$A04" "$SLOT")
R2=$(new_request "$A03" "$A04" "$SLOT")
accept "$U04" "$R1" "$HOLD" "$OUT/2a" &
sleep 0.4
accept "$U04" "$R2" 0 "$OUT/2b"
wait
RA=$(result "$OUT/2a"); RB=$(result "$OUT/2b")
[ "$RA" = ok ] || fail "first accept should succeed, got '$RA'"
[ "$RB" = NW004 ] || fail "second accept should answer NW004, got '$RB'"
[ "$(scheduled_in_slot "$SLOT")" = 1 ] || fail "one receiver accepting two requests at once must produce exactly one meeting"
pass "one receiver accepts two requests for one slot at once: exactly one meeting"
cleanup_slot "$SLOT"

# ---------------------------------------------------------------------------------------------
# 3. a writer that does not take the advisory lock: the unique index decides
# ---------------------------------------------------------------------------------------------
R1=$(new_request "$A01" "$A04" "$SLOT")
"${PSQL[@]}" >"$OUT/3a" 2>&1 <<SQL &
begin;
insert into networking.meetings (event_id, slot_id, location_id, attendee_a, attendee_b)
select '$EVENT', '$SLOT', l.id, '$A01', '$A02'
from networking.locations l where l.event_id = '$EVENT' and l.reserved_group_id is null order by l.sort_order limit 1;
select pg_sleep($HOLD);
commit;
SQL
sleep 0.4
accept "$U04" "$R1" 0 "$OUT/3b"
wait
RB=$(result "$OUT/3b")
[ "$RB" = NW001 ] || fail "accept racing a direct booking of the sender should answer NW001, got '$RB'"
[ "$(scheduled_in_slot "$SLOT")" = 1 ] || fail "the direct booking and the accept must not both create a meeting"
pass "an accept racing a direct booking of the same attendee in the slot: exactly one meeting, the accept answers NW001"
cleanup_slot "$SLOT"
