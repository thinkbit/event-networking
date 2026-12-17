import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The server actions pull in cookies and Supabase; the markup does not need them.
vi.mock("@/app/(app)/messages/actions", () => ({ pollThread: vi.fn(), sendMessage: vi.fn() }));

import type { ChatMessage } from "@/lib/domain/messages";
import { ThreadView } from "./thread-view";

/** NET-07-4: the composer on a phone and the screen-reader announcer of a conversation. */
const ME = "c0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";

const hello: ChatMessage = {
  id: "1",
  senderId: OTHER,
  recipientId: ME,
  body: "Hello",
  createdAt: "2026-12-10T02:42:00Z",
  readAt: null,
};

function render(canSend = true) {
  return renderToStaticMarkup(
    <ThreadView
      eventId="e0000000-0000-4000-8000-000000000001"
      meId={ME}
      otherId={OTHER}
      otherName="Sample Attendee 02"
      timeZone="Asia/Manila"
      initialMessages={[hello]}
      initialCanSend={canSend}
    />,
  );
}

/** The class list of the first element that has `marker` in its attributes. */
function classesOf(html: string, marker: string): string[] {
  const tag = new RegExp(`<[^>]*${marker}[^>]*>`).exec(html)?.[0] ?? "";
  return (/class="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/);
}

describe("ThreadView on a phone (NET-07-4)", () => {
  const html = render();

  it("keeps the composer at the bottom of the screen, lifted by the keyboard inset, over an opaque background", () => {
    const form = classesOf(html, 'data-slot="message-composer"');
    expect(form).toContain("sticky");
    expect(form).toContain("bottom-[var(--keyboard-inset,0px)]");
    expect(form).toContain("bg-background");
  });

  it("puts Send beside the box, 44 px tall on a phone, and limits how tall the box grows", () => {
    expect(html).toMatch(/<div class="flex items-end gap-2"><textarea[^>]*><\/textarea><button/);
    expect(classesOf(html, 'type="submit"')).toEqual(expect.arrayContaining(["h-11", "sm:h-9"]));
    expect(classesOf(html, 'id="message-body"')).toEqual(expect.arrayContaining(["min-h-11", "max-h-32", "sm:min-h-20"]));
  });

  it("lets the conversation shrink with the screen without disappearing", () => {
    expect(classesOf(html, 'role="log"')).toEqual(expect.arrayContaining(["h-[50dvh]", "min-h-48", "overflow-y-auto"]));
  });

  it("names what the counter counts and keeps the keyboard shortcut for larger screens", () => {
    expect(html).toContain("0 / 1,000 characters");
    expect(html).toMatch(/<span class="hidden sm:inline"> · Ctrl\+Enter to send \(⌘\+Enter on a Mac\)<\/span>/);
  });
});

describe("ThreadView announcer (NET-07-4)", () => {
  it("starts empty, so opening a conversation reads nothing out", () => {
    expect(render()).toMatch(/<p data-slot="thread-announcer" role="status" aria-live="polite" class="sr-only"><\/p>/);
  });

  it("is there even when the conversation is closed", () => {
    expect(render(false)).toContain('data-slot="thread-announcer"');
  });
});
