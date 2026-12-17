/**
 * Number formatting for the organizer screens (NET-08-4). Pure functions, no I/O.
 *
 * Counts get thousands separators ("1,250"); percentages always show one decimal ("62.5%", "40.0%").
 * Used on screen only: CSV exports keep plain numbers so a spreadsheet can calculate with them.
 */

const COUNT = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 });
const PERCENT = new Intl.NumberFormat("en-PH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "1,250". Non-finite input shows as "0". */
export function formatCount(value: number): string {
  return COUNT.format(Number.isFinite(value) ? value : 0);
}

/** "62.5%" (one decimal, always). `null` (nothing to divide by) shows as "–". */
export function formatPercentValue(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "–" : `${PERCENT.format(value)}%`;
}

/**
 * `part / whole` as a percentage with one decimal (62.5), or null when `whole` is 0.
 * Rounding never overstates: below 100 % of the whole it stops at 99.9, above 0 it starts at 0.1,
 * so "100.0%" always means all of them and "0.0%" always means none.
 */
export function percentWithOneDecimal(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  const clamped = Math.min(Math.max(part, 0), whole);
  const rounded = Math.round((clamped / whole) * 1000) / 10;
  if (clamped < whole && rounded >= 100) return 99.9;
  if (clamped > 0 && rounded <= 0) return 0.1;
  return rounded;
}
