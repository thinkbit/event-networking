import { execFileSync, spawnSync } from "node:child_process";

/**
 * Test-only access to the local database, for the few things a journey cannot do through the app
 * (moving the seed dates, reading what an RPC wrote to the outbox, and calling an RPC "by force" as
 * a signed-in attendee). It talks to the local Supabase container's `psql`, or to any Postgres
 * given in E2E_DB_URL when `psql` is on the PATH. Local and CI only; never point it at a real
 * project. Fake data only.
 */
const CONTAINER = process.env.E2E_DB_CONTAINER ?? "supabase_db_event-networking";

function psql(args: string[], sql: string): string {
  if (process.env.E2E_DB_URL) {
    return execFileSync("psql", [process.env.E2E_DB_URL, ...args], { input: sql, encoding: "utf8" });
  }
  return execFileSync("docker", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", ...args], { input: sql, encoding: "utf8" });
}

/** Runs a script and fails on any error. */
export function runSql(sql: string): void {
  psql(["-v", "ON_ERROR_STOP=1", "-q"], sql);
}

/** Runs one query and returns its rows as arrays of text (tuples only, "|" separated). */
export function queryRows(sql: string): string[][] {
  const out = psql(["-v", "ON_ERROR_STOP=1", "-q", "-At", "-F", "|"], sql);
  return out
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.split("|"));
}

/**
 * Calls a statement as a signed-in user, the way PostgREST does (role `authenticated`, the user's
 * id in the JWT claims), and returns the SQLSTATE and message of the error, or null when it worked.
 * This is the "forced API call": it skips the app's screens, but not the database rules. The work
 * is rolled back, so a call that would succeed changes nothing.
 */
export function asUserError(userId: string, statement: string): { code: string; message: string } | null {
  if (!/^[0-9a-f-]{36}$/.test(userId)) throw new Error("asUserError: userId must be a uuid");
  const sql = `
    begin;
    set local role authenticated;
    select set_config('request.jwt.claim.sub', '${userId}', true), set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true);
    do $$ begin
      perform ${statement};
    exception when others then
      raise notice 'E2E_ERR|%|%', sqlstate, sqlerrm;
    end $$;
    rollback;`;
  const args = process.env.E2E_DB_URL
    ? ["psql", [process.env.E2E_DB_URL, "-v", "ON_ERROR_STOP=1", "-q"]]
    : ["docker", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q"]];
  const result = spawnSync(args[0] as string, args[1] as string[], { input: sql, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`psql failed: ${result.stderr}`);
  const hit = /E2E_ERR\|([0-9A-Z]{5})\|(.*)/.exec(result.stderr);
  return hit ? { code: hit[1], message: hit[2] } : null;
}

/**
 * Calls a function as a signed-in user and keeps the result (the same as the app does through
 * PostgREST). Returns the function's value, and throws if the database refuses. Used to prepare
 * data the journey does not drive from a screen (for example the organizer filling tables).
 */
export function asUserValue(userId: string, call: string): string {
  if (!/^[0-9a-f-]{36}$/.test(userId)) throw new Error("asUserValue: userId must be a uuid");
  const rows = queryRows(`
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true);
    select ${call};
    commit;`);
  return rows[rows.length - 1]?.[0] ?? "";
}
