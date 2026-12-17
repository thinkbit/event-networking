#!/usr/bin/env bash
# Runs the SQL/RLS tests against a THROWAWAY local Postgres 16 (never a Supabase project):
#   1. (re)creates database $TEST_DB
#   2. applies supabase/tests/support/auth_stub.sql (roles anon/authenticated/service_role,
#      auth.users, auth.uid()), every migration in order, and supabase/seed.sql
#   3. runs supabase/tests/rls_test.sql, then every supabase/tests/*.test.sql file, and counts the "ok - " lines
#
# Connection comes from the usual libpq variables (PGHOST, PGPORT, PGUSER); the user must be a
# superuser on that throwaway server. Example with a temporary cluster:
#   initdb -D /var/tmp/pgnet/data -A trust -U postgres
#   pg_ctl -D /var/tmp/pgnet/data -o "-p 55432 -k /var/tmp/pgnet -c listen_addresses=" start
#   PGHOST=/var/tmp/pgnet PGPORT=55432 PGUSER=postgres bash supabase/tests/run.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEST_DB="${TEST_DB:-networking_test}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" -d postgres -c "drop database if exists \"$TEST_DB\"" -c "create database \"$TEST_DB\"" >/dev/null

"${PSQL[@]}" -d "$TEST_DB" -f "$ROOT/supabase/tests/support/auth_stub.sql" >/dev/null
for migration in "$ROOT"/supabase/migrations/*.sql; do
  "${PSQL[@]}" -d "$TEST_DB" -f "$migration" >/dev/null
done
"${PSQL[@]}" -d "$TEST_DB" -f "$ROOT/supabase/seed.sql" >/dev/null

OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT
if ! "${PSQL[@]}" -d "$TEST_DB" -f "$ROOT/supabase/tests/rls_test.sql" >"$OUT" 2>&1; then
  grep -E "ok - |ERROR" "$OUT" | sed 's/^.*NOTICE:  //'
  echo "FAILED"
  exit 1
fi

grep -E "NOTICE:  ok - " "$OUT" | sed 's/^.*NOTICE:  //'
total=$(grep -c "NOTICE:  ok - " "$OUT" || true)

# Each task's own checks live in their own file (supabase/tests/<topic>.test.sql), run after rls_test.sql.
for test in "$ROOT"/supabase/tests/*.test.sql; do
  [ -e "$test" ] || continue
  if ! "${PSQL[@]}" -d "$TEST_DB" -f "$test" >"$OUT" 2>&1; then
    grep -E "ok - |ERROR" "$OUT" | sed 's/^.*NOTICE:  //'
    echo "FAILED: $(basename "$test")"
    exit 1
  fi
  n=$(grep -c "NOTICE:  ok - " "$OUT" || true)
  total=$((total + n))
  echo "ok  $(basename "$test"): $n checks"
done
# Real two-session races (cannot be written in a single SQL file).
if [ -f "$ROOT/supabase/tests/concurrency.sh" ]; then
  if ! race_out="$(TEST_DB="$TEST_DB" bash "$ROOT/supabase/tests/concurrency.sh" 2>&1)"; then
    echo "$race_out"
    echo "FAILED: concurrency.sh"
    exit 1
  fi
  n=$(grep -c "^ok - " <<<"$race_out" || true)
  total=$((total + n))
  echo "ok  concurrency.sh: $n checks"
fi
echo "PASSED: $total checks"
