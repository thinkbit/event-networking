import { vi } from "vitest";

type Result = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null };

/**
 * A minimal stand-in for the Supabase server client in action tests. Every query chain is recorded
 * in `calls` (table + method names), so a test can assert that nothing was written. `from` results
 * come from `tables[table]` (or a function of the recorded chain); `rpc` is a plain vi.fn.
 */
export function fakeSupabase() {
  const calls: { table: string; chain: string[]; args: unknown[][] }[] = [];
  const tables: Record<string, Result | ((chain: string[]) => Result)> = {};
  const rpc = vi.fn<(...args: unknown[]) => Promise<Result>>(async () => ({ data: null, error: null }));

  function from(table: string) {
    const chain: string[] = [];
    const args: unknown[][] = []; // arguments of each chained call, parallel to `chain`
    calls.push({ table, chain, args });
    const resolve = () => {
      const entry = tables[table] ?? { data: null, error: null };
      return Promise.resolve(typeof entry === "function" ? entry(chain) : entry);
    };
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "insert", "update", "delete", "upsert", "eq", "in", "ilike", "order", "limit", "single", "maybeSingle"]) {
      builder[method] = (...callArgs: unknown[]) => {
        chain.push(method);
        args.push(callArgs);
        return builder;
      };
    }
    builder.then = (onFulfilled: (value: Result) => unknown, onRejected?: (reason: unknown) => unknown) =>
      resolve().then(onFulfilled, onRejected);
    return builder;
  }

  const writes = () => calls.filter((c) => c.chain.some((m) => ["insert", "update", "delete", "upsert"].includes(m)));
  return { client: { from, rpc }, calls, tables, rpc, writes };
}
