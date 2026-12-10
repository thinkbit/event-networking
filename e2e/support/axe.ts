import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Accessibility checks with axe-core. axe-core is MPL-2.0 (a test tool, never shipped): it is NOT in
 * package.json; the copy used here is the one eslint-config-next already installs (through
 * eslint-plugin-jsx-a11y). It is read from node_modules and injected into the page under test.
 */
type AxeViolation = {
  id: string;
  impact: "minor" | "moderate" | "serious" | "critical" | null;
  help: string;
  nodes: { target: unknown[]; failureSummary?: string }[];
};

declare global {
  interface Window {
    axe: { run: (context: Document, options: object) => Promise<{ violations: AxeViolation[] }> };
  }
}

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export async function axeViolations(page: Page): Promise<AxeViolation[]> {
  if (!(await page.evaluate(() => typeof window.axe !== "undefined"))) {
    await page.addScriptTag({ path: require.resolve("axe-core") });
  }
  return page.evaluate(
    async (tags) => (await window.axe.run(document, { runOnly: { type: "tag", values: tags } })).violations,
    TAGS,
  );
}

/** Fails on critical and serious violations; lists the rest (moderate, minor) as a test annotation. */
export async function expectNoSeriousViolations(page: Page, name: string, info: TestInfo): Promise<void> {
  const violations = await axeViolations(page);
  const describe = (v: AxeViolation) =>
    `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${JSON.stringify(v.nodes[0]?.target)}`;
  const blocking = violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  const other = violations.filter((v) => v.impact !== "critical" && v.impact !== "serious");
  if (other.length > 0) info.annotations.push({ type: `axe (${name})`, description: other.map(describe).join(" | ") });
  expect.soft(blocking.map(describe), `critical or serious axe violations on ${name}`).toEqual([]);
}
