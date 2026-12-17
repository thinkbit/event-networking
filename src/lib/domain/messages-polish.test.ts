import { describe, expect, it } from "vitest";

import {
  MESSAGE_SENT_ANNOUNCEMENT,
  newMessagesAnnouncement,
  threadLinkLabel,
  type ChatMessage,
} from "./messages";

/** NET-07-4: the screen-reader texts of the messaging screens. */
const ME = "c0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";

const message = (id: string, senderId: string, body: string, readAt: string | null = null): ChatMessage => ({
  id,
  senderId,
  recipientId: senderId === ME ? OTHER : ME,
  body,
  createdAt: `2026-12-10T02:4${id}:00Z`,
  readAt,
});

describe("threadLinkLabel", () => {
  it("is the name, the unread count when there is one, and what the link does, with no stray spaces", () => {
    expect(threadLinkLabel("Sample Attendee 02", 0)).toBe("Sample Attendee 02, open conversation");
    expect(threadLinkLabel("Sample Attendee 02", 1)).toBe("Sample Attendee 02, 1 unread message, open conversation");
    expect(threadLinkLabel("Sample Attendee 02", 120)).toBe("Sample Attendee 02, 120 unread messages, open conversation");
  });

  it("says when a conversation is closed (it can still be opened and read)", () => {
    expect(threadLinkLabel("Sample Attendee 04", 0, false)).toBe("Sample Attendee 04, closed, open conversation");
    expect(threadLinkLabel("Sample Attendee 04", 2, false)).toBe("Sample Attendee 04, 2 unread messages, closed, open conversation");
  });
});

describe("newMessagesAnnouncement", () => {
  const first = message("1", OTHER, "Hello");
  const mine = message("2", ME, "Hi back");

  it("reads a new message from the other person with their name", () => {
    expect(newMessagesAnnouncement([first], [first, message("3", OTHER, "See you at\n  Table 4")], ME, "Sample Attendee 02")).toBe(
      "Sample Attendee 02: See you at Table 4",
    );
  });

  it("counts several new messages and reads the latest", () => {
    const after = [first, message("3", OTHER, "One"), message("4", OTHER, "Two")];
    expect(newMessagesAnnouncement([first], after, ME, "Sample Attendee 02")).toBe(
      "2 new messages from Sample Attendee 02. Latest: Two",
    );
  });

  it("stays quiet for my own messages, messages already shown and read receipts", () => {
    expect(newMessagesAnnouncement([first], [first, mine], ME, "Sample Attendee 02")).toBeNull();
    expect(newMessagesAnnouncement([first, mine], [first, mine], ME, "Sample Attendee 02")).toBeNull();
    const read = { ...mine, readAt: "2026-12-10T02:50:00Z" };
    expect(newMessagesAnnouncement([first, mine], [first, read], ME, "Sample Attendee 02")).toBeNull();
  });

  it("is plain text: markup in the message is read as typed", () => {
    expect(newMessagesAnnouncement([], [message("5", OTHER, "<b>hi</b>")], ME, "X")).toBe("X: <b>hi</b>");
  });

  it("confirms a sent message in a short sentence", () => {
    expect(MESSAGE_SENT_ANNOUNCEMENT).toBe("Message sent.");
  });
});
