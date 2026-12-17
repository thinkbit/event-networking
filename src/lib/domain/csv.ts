/**
 * CSV writing for the organizer exports (NET-08-2). Pure functions, no I/O.
 *
 * RFC 4180: CRLF line endings, fields containing a comma, quote or line break are quoted and
 * quotes are doubled. Cells that start with = + - @ (or a tab / carriage return) are prefixed with
 * a single quote so a spreadsheet shows them as text instead of running them as a formula
 * ("CSV injection": attendees type their own names and notes).
 */

export type CsvValue = string | number | null | undefined;

/** UTF-8 byte order mark: makes Excel open the file as UTF-8 (names with ñ, é, ...). */
export const CSV_BOM = "\uFEFF";

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

/** One CSV field. null / undefined become an empty field. */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : value;
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Data lines only (each followed by CRLF), for streaming a file page by page. Throws on a row of the wrong width. */
export function csvBody(width: number, rows: ReadonlyArray<readonly CsvValue[]>): string {
  let out = "";
  rows.forEach((row, index) => {
    if (row.length !== width) {
      throw new RangeError(`CSV row ${index + 1} has ${row.length} fields, expected ${width}`);
    }
    out += `${row.map(csvCell).join(",")}\r\n`;
  });
  return out;
}

/** Header row plus data rows, CRLF separated, with a trailing CRLF. Throws if a row has the wrong width. */
export function toCsv(headers: readonly string[], rows: ReadonlyArray<readonly CsvValue[]>): string {
  return `${headers.map(csvCell).join(",")}\r\n${csvBody(headers.length, rows)}`;
}
