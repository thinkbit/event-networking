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
#   4. one attendee accepts a "new time" proposal while the other cancels the meeting
#   5. the same, with the cancel slowed down instead
#      -> never a deadlock (40P01); the meeting ends cancelled and no slot stays booked
#   6. (NET-06-3) two UNRELATED pairs accept at once and only one table is in use
#      -> one meeting, one table, the loser answers NW002 and its request stays pending
#   7. (NET-06-3) two unrelated pairs accept at once with several tables
#      -> two meetings at two different tables, nobody twice in the slot
#   8. (NET-06-5) one attendee sends two requests at once with a limit of 1 request per day
#      -> exactly one request is stored, the other answers NW016
#   9. (NET-06-5) an organizer books a person while that person's pending request is accepted
#      -> exactly one meeting for that person in the slot, the accept answers NW004 (the booking expired its request)
set -euo pipefail

TEST_DB="${TEST_DB:-networking_test}"
PSQL=(psql -X -q -At -v ON_ERROR_STOP=1 -d "$TEST_DB")
HOLD=1.5 # seconds session 1 stays inside its transaction while session 2 starts
OUT="$(mktemp -d)"
cleanup() {
  rm -rf "$OUT"
  "${PSQL[@]}" -c "update networking.locations set active = true where event_id = 'e0000000-0000-4000-8000-000000000001'" >/dev/null 2>&1 || true
  "${PSQL[@]}" -c "delete from networking.request_limits where event_id = 'e0000000-0000-4000-8000-000000000001'; delete from networking.meeting_requests where from_attendee_id = 'c0000000-0000-4000-8000-000000000006'" >/dev/null 2>&1 || true
  "${PSQL[@]}" -c "drop trigger if exists nw_test_delay on networking.meetings; drop trigger if exists nw_test_delay on networking.meeting_requests; drop function if exists public.nw_test_delay();" >/dev/null 2>&1 || true
}
trap cleanup EXIT

EVENT=e0000000-0000-4000-8000-000000000001
A01=c0000000-0000-4000-8000-000000000001 # buyer
A02=c0000000-0000-4000-8000-000000000002 # seller
A03=c0000000-0000-4000-8000-000000000003 # buyer
A04=c0000000-0000-4000-8000-000000000004 # seller
U02=b0000000-0000-4000-8000-000000000012
U04=b0000000-0000-4000-8000-000000000014

# Test-only: a session that sets nw.test_sleep waits after each meeting insert or update (dropped on exit).
"${PSQL[@]}" >/dev/null <<'SQL'
set client_min_messages = warning;
create or replace function public.nw_test_delay() returns trigger language plpgsql as $$
declare s text := current_setting('nw.test_sleep', true);
begin
  if coalesce(s, '') <> '' then perform pg_sleep(s::numeric); end if;
  return null;
end $$;
drop trigger if exists nw_test_delay on networking.meetings;
create trigger nw_test_delay after insert or update on networking.meetings for each row execute function public.nw_test_delay();
drop trigger if exists nw_test_delay on networking.meeting_requests;
create trigger nw_test_delay after insert on networking.meeting_requests for each row execute function public.nw_test_delay();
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

# call_as <user> <seconds to wait after the meeting write> <outfile> <statement>:
# one transaction that prints "RESULT ok" or "RESULT <sqlstate>".
call_as() {
  "${PSQL[@]}" >"$3" 2>&1 <<SQL || true
begin;
select set_config('request.jwt.claim.sub', '$1', true);
select set_config('role', 'authenticated', true);
select set_config('nw.test_sleep', '$2', true);
do \$\$
begin
  perform $4;
  raise notice 'RESULT ok';
exception when others then
  raise notice 'RESULT %', sqlstate;
end
\$\$;
commit;
SQL
}

accept() { call_as "$1" "$3" "$4" "networking.accept_meeting_request('$2')"; } # user request delay outfile
cancel() { call_as "$1" "$3" "$4" "networking.cancel_meeting('$2')"; }          # user meeting delay outfile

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

# ---------------------------------------------------------------------------------------------
# 4 and 5. accept a proposal to move a meeting while the meeting is cancelled
# ---------------------------------------------------------------------------------------------
TARGET=$(slot_at '2026-12-10 11:30+08')
cleanup_slot "$TARGET"

setup_move() { # -> sets MEETING and PROPOSAL (01 and 04 meet at $SLOT, 04 proposes $TARGET)
  local first
  first=$(new_request "$A01" "$A04" "$SLOT")
  accept "$U04" "$first" 0 "$OUT/setup"
  [ "$(result "$OUT/setup")" = ok ] || fail "setup: accepting the first request failed"
  MEETING=$(sql "select id from networking.meetings where request_id = '$first'")
  PROPOSAL=$(sql "insert into networking.meeting_requests (event_id, from_attendee_id, to_attendee_id, slot_id, message, reschedules_meeting_id)
                  values ('$EVENT', '$A04', '$A01', '$TARGET', 'Sample new time', '$MEETING') returning id" | head -n1)
}
U01=b0000000-0000-4000-8000-000000000011

for variant in accept-slow cancel-slow; do
  setup_move
  if [ "$variant" = accept-slow ]; then
    accept "$U01" "$PROPOSAL" "$HOLD" "$OUT/4a" &
    sleep 0.4
    cancel "$U04" "$MEETING" 0 "$OUT/4b"
    wait
    RA=$(result "$OUT/4a"); RC=$(result "$OUT/4b")
    [ "$RA" = ok ] || fail "$variant: accepting the proposal should succeed, got '$RA'"
    [ "$RC" = ok ] || fail "$variant: the cancel waits for the move and then cancels, got '$RC'"
  else
    cancel "$U04" "$MEETING" "$HOLD" "$OUT/5a" &
    sleep 0.4
    accept "$U01" "$PROPOSAL" 0 "$OUT/5b"
    wait
    RC=$(result "$OUT/5a"); RA=$(result "$OUT/5b")
    [ "$RC" = ok ] || fail "$variant: the cancel should succeed, got '$RC'"
    [ "$RA" = NW004 ] || fail "$variant: a proposal for a cancelled meeting answers NW004, got '$RA'"
  fi
  [ "$(sql "select status from networking.meetings where id = '$MEETING'")" = cancelled ] || fail "$variant: the meeting must end cancelled"
  [ "$(sql "select count(*) from networking.meetings where status = 'scheduled' and slot_id in ('$SLOT', '$TARGET')")" = 0 ] \
    || fail "$variant: no slot may stay booked by a cancelled meeting"
  cleanup_slot "$SLOT"; cleanup_slot "$TARGET"
done
pass "accepting a new-time proposal while the meeting is cancelled (either one slowed down): no deadlock, the meeting ends cancelled and both slots are free"

# ---------------------------------------------------------------------------------------------
# 6 and 7. two unrelated pairs accept the same slot at the same moment
# ---------------------------------------------------------------------------------------------
TABLE1=91000000-0000-4000-8000-000000000001
SLOT=$(slot_at '2026-12-10 11:45+08')
cleanup_slot "$SLOT"

# 6. one table in use: 01 -> 04 and 03 -> 02 are different people, so only the table is contended.
sql "update networking.locations set active = false where event_id = '$EVENT' and id <> '$TABLE1'" >/dev/null
R1=$(new_request "$A01" "$A04" "$SLOT")
R2=$(new_request "$A03" "$A02" "$SLOT")
accept "$U04" "$R1" "$HOLD" "$OUT/6a" &
sleep 0.4
accept "$U02" "$R2" 0 "$OUT/6b"
wait
RA=$(result "$OUT/6a"); RB=$(result "$OUT/6b")
[ "$RA" = ok ] || fail "6: the first accept should succeed, got '$RA'"
[ "$RB" = NW002 ] || fail "6: the second accept must answer NW002 (no free table), got '$RB'"
[ "$(scheduled_in_slot "$SLOT")" = 1 ] || fail "6: one table must host exactly one meeting in the slot"
[ "$(sql "select count(*) from networking.meetings where slot_id = '$SLOT' and location_id = '$TABLE1' and status = 'scheduled'")" = 1 ] \
  || fail "6: the one meeting must be at the one table in use"
[ "$(sql "select status from networking.meeting_requests where id = '$R2'")" = pending ] || fail "6: the request that lost the table stays pending"
pass "two unrelated pairs accept for the only free table at once: exactly one meeting, the other gets NW002 and stays pending"
cleanup_slot "$SLOT"

# 7. several tables: both succeed, at different tables.
sql "update networking.locations set active = true where event_id = '$EVENT'" >/dev/null
R1=$(new_request "$A01" "$A04" "$SLOT")
R2=$(new_request "$A03" "$A02" "$SLOT")
accept "$U04" "$R1" "$HOLD" "$OUT/7a" &
sleep 0.4
accept "$U02" "$R2" 0 "$OUT/7b"
wait
RA=$(result "$OUT/7a"); RB=$(result "$OUT/7b")
[ "$RA" = ok ] || fail "7: the first accept should succeed, got '$RA'"
[ "$RB" = ok ] || fail "7: the second accept should succeed at another table, got '$RB'"
[ "$(scheduled_in_slot "$SLOT")" = 2 ] || fail "7: both pairs must be booked"
[ "$(sql "select count(distinct location_id) from networking.meetings where slot_id = '$SLOT' and status = 'scheduled'")" = 2 ] \
  || fail "7: the two meetings must be at two different tables"
[ "$(sql "select count(*) from (select attendee_id from networking.meeting_participants where slot_id = '$SLOT' and status = 'scheduled' group by attendee_id having count(*) > 1) d")" = 0 ] \
  || fail "7: nobody may be in two meetings in the slot"
pass "two unrelated pairs accept the same slot at once with several tables: two meetings at two different tables"
cleanup_slot "$SLOT"

# ---------------------------------------------------------------------------------------------
# 8. request limit: two requests of one attendee at once (limit 1 per day)
# ---------------------------------------------------------------------------------------------
A06=c0000000-0000-4000-8000-000000000006 # buyer
U06=b0000000-0000-4000-8000-000000000016
sql "delete from networking.meeting_requests where from_attendee_id = '$A06'" >/dev/null
sql "insert into networking.request_limits (event_id, max_requests_per_day) values ('$EVENT', 1) on conflict (event_id) do update set max_requests_per_day = 1, max_pending_requests = null" >/dev/null
call_as "$U06" "$HOLD" "$OUT/8a" "networking.request_meeting('$A02', '$SLOT')" &
sleep 0.4
call_as "$U06" 0 "$OUT/8b" "networking.request_meeting('$A04', '$SLOT')"
wait
RA=$(result "$OUT/8a"); RB=$(result "$OUT/8b")
[ "$RA" = ok ] || fail "8: the first request should succeed, got '$RA'"
[ "$RB" = NW016 ] || fail "8: the second request must answer NW016 (daily limit), got '$RB'"
[ "$(sql "select count(*) from networking.meeting_requests where from_attendee_id = '$A06'")" = 1 ] \
  || fail "8: a limit of 1 must leave exactly one stored request"
pass "two requests of one attendee at once with a limit of 1 per day: exactly one is stored, the other gets NW016"
sql "delete from networking.meeting_requests where from_attendee_id = '$A06'; delete from networking.request_limits where event_id = '$EVENT';" >/dev/null

# ---------------------------------------------------------------------------------------------
# 9. organizer booking racing an accept for the same attendee in one slot
# ---------------------------------------------------------------------------------------------
UORG=b0000000-0000-4000-8000-000000000001
sql "update networking.locations set active = true where event_id = '$EVENT'" >/dev/null
cleanup_slot "$SLOT"
R1=$(new_request "$A01" "$A04" "$SLOT")
call_as "$UORG" "$HOLD" "$OUT/9a" "networking.organizer_book_meeting('$A03', '$A04', '$SLOT')" &
sleep 0.4
accept "$U04" "$R1" 0 "$OUT/9b"
wait
RA=$(result "$OUT/9a"); RB=$(result "$OUT/9b")
[ "$RA" = ok ] || fail "9: the organizer booking should succeed, got '$RA'"
[ "$RB" = NW004 ] || fail "9: the accept must answer NW004 (the booking expired the request), got '$RB'"
[ "$(sql "select count(*) from networking.meeting_participants where slot_id = '$SLOT' and attendee_id = '$A04' and status = 'scheduled'")" = 1 ] \
  || fail "9: the attendee must be in exactly one meeting in the slot"
pass "an organizer booking and an accept for the same attendee at once: exactly one meeting, the accept gets NW004 (its request expired)"
cleanup_slot "$SLOT"
