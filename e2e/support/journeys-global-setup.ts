import { readFileSync } from "node:fs";
import { join } from "node:path";

import { runSql } from "./db";

/**
 * Runs once before the journey tests. The seed's meeting times are fixed dates, so this moves the
 * seed event to start tomorrow when its dates are over (see e2e/support/shift-seed-dates.sql).
 * Set E2E_SKIP_SEED_SHIFT=1 to skip it.
 */
export default function globalSetup() {
  if (process.env.E2E_SKIP_SEED_SHIFT === "1") return;
  runSql(readFileSync(join(__dirname, "shift-seed-dates.sql"), "utf8"));
}
