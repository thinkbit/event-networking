import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Accessibility checks with axe-core. axe-core is MPL-2.0 (a test tool, never shipped): it is NOT in
 * package.json. Like the other a11y specs, `AXE_CORE_PATH` can point to an axe.min.js; without it the
 * copy eslint-config-next already installs (through eslint-plugin-jsx-a11y) is read from node_modules.
 * Either way it is injected into the page under test. (No `declare global`: other specs declare
 * `Window.axe` with their own types.)
 */
type AxeViolation = {
  id: string;
  impact: "minor" | "moderate" | "serious" | "critical" | null;
  help: string;
  nodes: { target: unknown[]; failureSummary?: string }[];
};

type AxeWindow = { axe?: { run: (context: Document, options: object) => Promise<{ violations: AxeViolation[] }> } };

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export async function axeViolations(page: Page): Promise<AxeViolation[]> {
  if (!(await page.evaluate(() => typeof (window as unknown as AxeWindow).axe !== "undefined"))) {
    await page.addScriptTag({ path: process.env.AXE_CORE_PATH || require.resolve("axe-core") });
  }
  return page.evaluate(async (tags) => {
    const axe = (window as unknown as AxeWindow).axe;
    if (!axe) throw new Error("axe-core did not load");
    return (await axe.run(document, { runOnly: { type: "tag", values: tags } })).violations;
  }, TAGS);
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
