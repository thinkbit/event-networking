import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PersonCard } from "@/components/directory/person-card";
import { readStoredLinks } from "@/lib/domain/profile-input";
import { ProfileCard } from "./profile-card";

const ATTACK = `<script>alert("x")</script><img src=x onerror=alert(1)>`;

describe("ProfileCard shows scripts as plain text (NET-02-3)", () => {
  it("escapes markup in name, job title, company and bio", () => {
    const html = renderToStaticMarkup(
      <ProfileCard name={ATTACK} jobTitle={ATTACK} company={ATTACK} bio={ATTACK} links={[]} photoUrl={null} />,
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders only http(s) links, from what the database returned", () => {
    const links = readStoredLinks([
      { label: "Site", url: "https://example.ph" },
      { label: "Evil", url: "javascript:alert(1)" },
      { label: "Data", url: "data:text/html,<script>alert(1)</script>" },
    ]);
    const html = renderToStaticMarkup(
      <ProfileCard name="Sample Attendee 01" jobTitle={null} company={null} bio={null} links={links} photoUrl={null} />,
    );
    expect(html).toContain('href="https://example.ph"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text");
  });

  it("opens links safely", () => {
    const html = renderToStaticMarkup(
      <ProfileCard
        name="Sample Attendee 01"
        jobTitle={null}
        company={null}
        bio={null}
        links={[{ label: "Site", url: "https://example.ph" }]}
        photoUrl={null}
      />,
    );
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe("PersonCard", () => {
  it("escapes markup and never shows an email address", () => {
    const html = renderToStaticMarkup(
      <PersonCard
        id="c0000000-0000-4000-8000-000000000002"
        name={ATTACK}
        jobTitle="Sales Director"
        company="Sample Payments Inc."
        groupName={null}
        photoUrl={null}
        isSelf={false}
      />,
    );
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toMatch(/@example\./);
  });
});

describe("ProfileCard headings and fallbacks", () => {
  const base = { jobTitle: null, company: null, bio: null, links: [], photoUrl: null };

  it("uses an h3 for the name by default and an h1 when it is the page's main content", () => {
    expect(renderToStaticMarkup(<ProfileCard name="Sample Attendee 01" {...base} />)).toContain("<h3");
    const main = renderToStaticMarkup(<ProfileCard name="Sample Attendee 01" {...base} headingLevel="h1" />);
    expect(main).toContain("<h1");
    expect(main).not.toContain("<h3");
  });

  it("shows an illustrated avatar, labelled as a missing photo, when there is no photo", () => {
    const html = renderToStaticMarkup(<ProfileCard name="Sample Attendee 01" {...base} />);
    expect(html).toContain("fill-avatar-skin-"); // the drawn person (UI.md "Brand")
    expect(html).toContain('aria-label="No photo yet for Sample Attendee 01"');
    expect(html).not.toContain("<img");
  });
});
