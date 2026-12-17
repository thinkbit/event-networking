import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The server actions pull in cookies and Supabase; the markup does not need them.
vi.mock("@/app/(app)/messages/actions", () => ({ pollThread: vi.fn(), sendMessage: vi.fn() }));

import type { ChatMessage } from "@/lib/domain/messages";
import { ThreadView } from "./thread-view";

const ME = "c0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";
const ATTACK = `<script>alert("x")</script><img src=x onerror=alert(1)> **bold** [x](javascript:alert(1))`;

function render(messages: ChatMessage[], canSend = true, otherName = "Sample Attendee 02") {
  return renderToStaticMarkup(
    <ThreadView
      eventId="e0000000-0000-4000-8000-000000000001"
      meId={ME}
      otherId={OTHER}
      otherName={otherName}
      timeZone="Asia/Manila"
      initialMessages={messages}
      initialCanSend={canSend}
    />,
  );
}

const message = (id: string, senderId: string, body: string, readAt: string | null = null): ChatMessage => ({
  id,
  senderId,
  recipientId: senderId === ME ? OTHER : ME,
  body,
  createdAt: "2026-12-10T02:42:00Z",
  readAt,
});

describe("ThreadView (NET-07-1)", () => {
  it("shows message text as plain text: markup, markdown and links are not interpreted", () => {
    const html = render([message("1", OTHER, ATTACK), message("2", ME, ATTACK)]);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("<strong");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("**bold**");
    expect(html).toContain("whitespace-pre-wrap");
  });

  it("escapes markup in the other person's name too", () => {
    const html = render([], true, ATTACK);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
  });

  it("is a labelled log with a polite announcer, tells mine from theirs for screen readers, and marks read messages", () => {
    const html = render([message("1", OTHER, "Hello"), message("2", ME, "Hi back", "2026-12-10T02:43:00Z")]);
    expect(html).toContain('role="log"');
    // NET-07-4: new messages are read out by one status region; the log is not live, so nothing is read twice.
    expect(html).toMatch(/role="log" aria-live="off"/);
    expect(html).toMatch(/data-slot="thread-announcer" role="status" aria-live="polite"/);
    expect(html).toContain("Conversation with Sample Attendee 02");
    expect(html).toContain("Sample Attendee 02: ");
    expect(html).toContain("You: ");
    expect(html).toContain("Read");
    expect(html).toContain("10:42");
  });

  it("invites the first message in an empty thread", () => {
    expect(render([])).toContain("No messages yet. Say hello to Sample Attendee 02.");
  });

  it("offers a labelled composer with a counter when messaging is open", () => {
    const html = render([message("1", OTHER, "Hello")]);
    expect(html).toContain('for="message-body"');
    expect(html).toContain("Message to Sample Attendee 02");
    expect(html).toContain("0 / 1,000");
    expect(html).toContain("Send");
  });

  it("replaces the composer with a closed notice when messaging is not open", () => {
    const html = render([message("1", OTHER, "Hello")], false);
    expect(html).not.toContain("<textarea");
    expect(html).toContain("This conversation is closed");
    expect(html).toContain("Hello"); // the history stays readable
  });
});
