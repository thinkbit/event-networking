import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EMPTY_FILTERS } from "@/lib/domain/directory";
import {
  CarriedFilters,
  DirectoryFilterPanel,
  DirectorySearchBar,
  FilterFields,
} from "./directory-filters";

const options = {
  filters: {
    ...EMPTY_FILTERS,
    q: "retail",
    groupId: "f0000000-0000-4000-8000-000000000001",
  },
  companies: ["Sample Retail Corp", "Sample Payments Inc."],
  groups: [{ id: "f0000000-0000-4000-8000-000000000001", name: "Buyer" }],
  tags: [
    {
      id: "d1000000-0000-4000-8000-000000000001",
      name: "Fintech",
      categoryName: "Industry",
    },
  ],
} as Parameters<typeof DirectoryFilterPanel>[0];

const ids = (html: string) =>
  [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);

describe("directory filters", () => {
  const side = renderToStaticMarkup(
    <DirectoryFilterPanel {...options} active />,
  );
  const bar = renderToStaticMarkup(
    <DirectorySearchBar filters={options.filters} />,
  );
  const sheet = renderToStaticMarkup(
    <>
      <CarriedFilters filters={options.filters} omit="filters" />
      <FilterFields idPrefix="dir-sheet" {...options} />
    </>,
  );

  it("gives every field of every layout a visible label", () => {
    for (const html of [side, bar, sheet]) {
      for (const id of ids(html).filter((i) =>
        /-(q|company|group|tag|kind)$/.test(i),
      )) {
        expect(html, id).toContain(`for="${id}"`);
      }
    }
  });

  it("uses unique ids across the side panel, the phone search bar and the sheet", () => {
    const all = [...ids(side), ...ids(bar), ...ids(sheet)];
    expect(new Set(all).size).toBe(all.length);
  });

  it("offers every filter on the side panel and offers Clear filters when something is set", () => {
    for (const name of ["q", "company", "group", "tag", "kind"])
      expect(side).toContain(`name="${name}"`);
    expect(side).toContain("Clear filters");
    expect(
      renderToStaticMarkup(
        <DirectoryFilterPanel {...options} active={false} />,
      ),
    ).not.toContain("Clear filters");
  });

  it("keeps the other half of the filters when only the search or only the sheet is submitted", () => {
    expect(bar).toContain(
      'type="hidden" name="group" value="f0000000-0000-4000-8000-000000000001"',
    );
    expect(bar).not.toContain('type="hidden" name="q"');
    expect(sheet).toContain('type="hidden" name="q" value="retail"');
    expect(sheet).not.toContain('type="hidden" name="group"');
  });
});
