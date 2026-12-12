import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ImportInvites, ImportProblems } from "@/components/invites/import-invites";
import { JoinCodeCard } from "@/components/invites/join-code-card";
import { ConfirmAction } from "./confirm-action";
import { EventForm } from "./event-form";
import { AddOrganizerForm } from "./organizer-forms";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("EventForm", () => {
  const html = render(
    <EventForm
      mode="create"
      orgs={[{ orgId: "o1", orgName: "Sample Org" }]}
      timeZones={["Asia/Manila", "UTC"]}
      initial={{ name: "", startsOn: "", endsOn: "", timeZone: "Asia/Manila", venue: "", description: "" }}
    />,
  );

  it("gives every field a visible label tied to it by id", () => {
    for (const [id, text] of [
      ["event-name", "Event name"],
      ["event-startsOn", "Start date"],
      ["event-endsOn", "End date"],
      ["event-timeZone", "Time zone"],
      ["event-venue", "Venue"],
      ["event-description", "Description"],
    ]) {
      expect(html).toMatch(new RegExp(`<label[^>]*for="${id}"[^>]*>${text}`));
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("marks the required fields and explains the star", () => {
    expect(html).toContain("are required.");
    expect((html.match(/aria-hidden="true" class="text-destructive">\*/g) ?? []).length).toBeGreaterThanOrEqual(4); // 3 labels + the note
    // Attribute order is not significant (Field adds the id after the control's own props).
    expect(html).toMatch(/<input(?=[^>]*\bid="event-name")(?=[^>]*\brequired)/);
  });

  it("shows no error summary before anything is submitted", () => {
    expect(html).not.toContain("need fixing");
  });
});

describe("AddOrganizerForm", () => {
  it("labels both fields, marks them required and points to the Roles list instead of long option text", () => {
    const html = render(<AddOrganizerForm orgId="o1" roles={["admin", "staff"]} />);
    expect(html).toMatch(/<label[^>]*for="organizer-email"[^>]*>Email/);
    expect(html).toMatch(/<label[^>]*for="organizer-role"[^>]*>Role/);
    expect(html).toContain(">Staff</option>");
    expect(html).not.toContain("Creates and edits events");
    expect(html).toContain("listed under Roles");
  });
});

describe("JoinCodeCard", () => {
  const card = (canRegenerate: boolean) =>
    render(<JoinCodeCard eventId="e1" eventName="Sample Summit" joinCode="SAMP1E" joinMode="invite" status="open" canRegenerate={canRegenerate} />);

  it("reads the code letter by letter for screen readers and has no aria-label on plain text", () => {
    const html = card(true);
    expect(html).toContain("Join code: S A M P 1 E");
    expect(html).not.toMatch(/<p[^>]*aria-label/);
  });

  it("copy buttons have visible text and no aria-label that hides it (WCAG 2.5.3)", () => {
    const html = card(true);
    expect(html).toMatch(/<button[^>]*>(?:<svg.*?<\/svg>)?Copy code<\/button>/);
    expect(html).toMatch(/<button[^>]*>(?:<svg.*?<\/svg>)?Copy link<\/button>/);
    expect(html).not.toContain('aria-label="Copy');
  });

  it("offers Regenerate code to owners and admins only", () => {
    expect(card(true)).toContain("Regenerate code");
    expect(card(false)).not.toContain("Regenerate code");
  });
});

describe("ConfirmAction", () => {
  it("renders only the trigger until it is pressed (the question is not in the page)", () => {
    const html = render(
      <ConfirmAction
        action={() => {}}
        fields={<input type="hidden" name="id" value="1" />}
        trigger="Close event"
        title="Close it?"
        description="Cannot be undone."
        confirmLabel="Close event"
      />,
    );
    expect(html).toContain("Close event");
    expect(html).toContain('type="hidden"');
    expect(html).not.toContain("Cannot be undone.");
  });
});

describe("ImportInvites (upload step)", () => {
  const html = render(<ImportInvites eventId="e1" groupNames={["Buyer", "Sponsor"]} />);

  it("has a labelled file field with its hint attached", () => {
    expect(html).toMatch(/<label[^>]*for="invite-file"[^>]*>CSV file/);
    expect(html).toMatch(/id="invite-file"[^>]*aria-describedby="invite-file-hint"|aria-describedby="invite-file-hint"[^>]*id="invite-file"/);
    expect(html).toContain("Groups in this event: Buyer, Sponsor");
  });
});

describe("ImportProblems", () => {
  const rows = [
    { line: 4, name: "Sample No Email", email: "", company: "", group: "", status: "invalid_email" as const, message: "email is missing" },
    { line: 7, name: "Sample Wrong Group", email: "wg@example.com", company: "", group: "Investor", status: "unknown_group" as const, message: 'no attendee group called "Investor" in this event' },
  ];

  it('names the row and the problem: "Row 4: email is missing"', () => {
    const html = render(<ImportProblems rows={rows} hiddenRows={0} />);
    expect(html).toContain("Row 4: email is missing");
    expect(html).toContain("Row 7: no attendee group called &quot;Investor&quot; in this event");
    expect(html).toContain("2 rows will not be added");
    expect(html).toContain("the header is row 1");
  });

  it("is a list, not a table, so it never scrolls sideways on a phone", () => {
    const html = render(<ImportProblems rows={rows} hiddenRows={0} />);
    expect(html).not.toContain("<table");
    expect(html).toContain("<ul");
  });

  it("counts rows that are not listed and renders nothing when there are none", () => {
    expect(render(<ImportProblems rows={rows} hiddenRows={198} />)).toContain("200 rows will not be added");
    expect(render(<ImportProblems rows={rows} hiddenRows={198} />)).toContain("198 more rows");
    expect(render(<ImportProblems rows={[]} hiddenRows={0} />)).toBe("");
  });
});
