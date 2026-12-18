import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CompanyBadge, companyIcon } from "./company-badge";
import { groupStyle } from "./group-style";
import { avatarSeed, IllustratedAvatar } from "./illustrated-avatar";
import { PersonAvatar } from "./person-avatar";

const strip = (html: string) => html.replace(/_R_[^_"]*_/g, "ID");

describe("IllustratedAvatar (UI.md Brand)", () => {
  it("draws the same person for the same seed and is decorative", () => {
    const a = strip(renderToStaticMarkup(<IllustratedAvatar seed="attendee-1" />));
    expect(strip(renderToStaticMarkup(<IllustratedAvatar seed="attendee-1" />))).toBe(a);
    expect(a).toContain('aria-hidden="true"');
    expect(a).not.toMatch(/#[0-9a-f]{3,6}/i); // theme tokens only
  });

  it("varies between people", () => {
    const seeds = Array.from({ length: 12 }, (_, i) => `person-${i}`);
    const drawings = new Set(seeds.map((s) => strip(renderToStaticMarkup(<IllustratedAvatar seed={s} />))));
    expect(drawings.size).toBeGreaterThan(6);
    expect(avatarSeed("x")).toBe(avatarSeed("x"));
  });
});

describe("PersonAvatar", () => {
  it("keeps the caller's accessible name on the fallback", () => {
    const html = renderToStaticMarkup(
      <PersonAvatar seed="s" fallbackProps={{ role: "img", "aria-label": "No photo yet for Sample Attendee 01" }} />,
    );
    expect(html).toContain('aria-label="No photo yet for Sample Attendee 01"');
    expect(html).not.toContain('aria-hidden="true" role="img"');
  });

  it("is hidden from screen readers when it has no name", () => {
    expect(renderToStaticMarkup(<PersonAvatar seed="s" />)).toContain('data-slot="avatar-fallback" class="flex size-full items-center justify-center rounded-full bg-transparent p-0" aria-hidden="true"');
  });
});

describe("CompanyBadge and groupStyle", () => {
  it("picks an icon from the name and always shows the name", () => {
    expect(companyIcon("Sample Bank")).toBe(companyIcon("Another Bank"));
    expect(renderToStaticMarkup(<CompanyBadge name="Sample Company 01" />)).toContain("Sample Company 01");
  });

  it("gives known groups their tone", () => {
    expect(groupStyle("Buyer").tone).toBe("blue");
    expect(groupStyle("Seller").tone).toBe("green");
    expect(groupStyle("Sponsor").tone).toBe("violet");
    expect(groupStyle("Delegate").tone).toBe("neutral");
  });
});
