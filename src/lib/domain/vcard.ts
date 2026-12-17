/**
 * vCard 3.0 for a saved contact (NET-07-2). Pure functions, no I/O.
 *
 * The card holds name, title, company and the contact's http(s) links, nothing else: there is no
 * email parameter at all, so an email can never end up in a download, and the owner's private note
 * is not included either. Text values are escaped, so a name or a title can never add a property.
 */
import { isSafeLinkUrl, type ProfileLink } from "./profile-input";

export type VCardInput = {
  name: string;
  jobTitle?: string | null;
  company?: string | null;
  links?: readonly ProfileLink[];
};

/**
 * Escapes a TEXT value (RFC 6350 section 3.4): backslash, comma, semicolon and line breaks. The
 * Unicode line breaks NEL (U+0085), LINE SEPARATOR (U+2028) and PARAGRAPH SEPARATOR (U+2029) count
 * as line breaks too: parsers that split lines the Unicode way (JavaScript regex `^`/`$`, Python
 * `splitlines()`) would otherwise read the rest of the value as a new property.
 */
export function escapeVCardText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/** Folds a content line at 75 octets (continuation lines start with one space), never inside a character. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  let limit = 75;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
      limit = 74; // the leading space of a continuation line counts
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** "Sample Attendee 02" -> family "02", given "Sample Attendee"; a single word is the given name. */
function splitName(name: string): { family: string; given: string } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { family: "", given: words[0] ?? "" };
  return { family: words[words.length - 1], given: words.slice(0, -1).join(" ") };
}

/** Strips characters that have no place in a text value (control characters other than line breaks). */
function clean(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

export function buildVCard(input: VCardInput): string {
  const name = clean(input.name).trim() || "Contact";
  const { family, given } = splitName(name);
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${escapeVCardText(family)};${escapeVCardText(given)};;;`, `FN:${escapeVCardText(name)}`];

  const company = clean(input.company ?? "").trim();
  if (company) lines.push(`ORG:${escapeVCardText(company)}`);
  const title = clean(input.jobTitle ?? "").trim();
  if (title) lines.push(`TITLE:${escapeVCardText(title)}`);

  let item = 0;
  for (const link of input.links ?? []) {
    if (!isSafeLinkUrl(link.url)) continue; // only http(s) links, however the row was stored
    // The parsed href: percent-encoded, no whitespace or line breaks (new URL() drops those), so it
    // cannot add a property. A URI value is not TEXT, so commas and semicolons stay as they are.
    const href = new URL(link.url).href;
    item += 1;
    const label = clean(link.label).trim();
    lines.push(`item${item}.URL:${href}`);
    if (label) lines.push(`item${item}.X-ABLabel:${escapeVCardText(label)}`);
  }

  lines.push("END:VCARD");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

/** "sample-attendee-02.vcf": ASCII only, so it is safe inside a Content-Disposition header. */
export function vcardFilename(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return `${slug || "contact"}.vcf`;
}
