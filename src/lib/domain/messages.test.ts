import { describe, expect, it } from "vitest";

import {
  countUnread,
  formatMessageTime,
  formatUnreadCount,
  mergeMessages,
  MESSAGE_DELIVERY_BUDGET_MS,
  MESSAGE_MAX_LENGTH,
  messageLength,
  normalizeMessageBody,
  POLL_INTERVAL_MS,
  previewText,
  sendErrorMessage,
  sendMessageInput,
  sortThreads,
  threadInput,
  toChatMessage,
  toThread,
  totalUnread,
  unreadLabel,
  type ChatMessage,
  type Thread,
} from "./messages";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";
const ME = "c0000000-0000-4000-8000-000000000001";

function message(id: string, createdAt: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id, senderId: OTHER, recipientId: ME, body: `Sample ${id}`, createdAt, readAt: null, ...extra };
}

function thread(name: string, lastAt: string | null, extra: Partial<Thread> = {}): Thread {
  return {
    otherId: `id-${name}`,
    name,
    company: null,
    jobTitle: null,
    photoPath: null,
    lastBody: lastAt ? "Hi" : null,
    lastFromMe: false,
    lastAt,
    unreadCount: 0,
    canSend: true,
    ...extra,
  };
}

describe("message body", () => {
  const parse = (body: string) => sendMessageInput.safeParse({ eventId: EVENT, recipientId: OTHER, body });

  it("accepts 1 to 1,000 characters and returns the trimmed text", () => {
    const one = parse("a");
    expect(one.success && one.data.body).toBe("a");
    expect(parse("a".repeat(MESSAGE_MAX_LENGTH)).success).toBe(true);
    const padded = parse("  Hello there  ");
    expect(padded.success && padded.data.body).toBe("Hello there");
  });

  it("rejects an empty or whitespace-only message", () => {
    for (const body of ["", "   ", "\n\t \r\n"]) {
      const result = parse(body);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0].message).toBe("Write a message first.");
    }
  });

  it("rejects more than 1,000 characters with a plain message", () => {
    const result = parse("a".repeat(MESSAGE_MAX_LENGTH + 1));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].message).toBe("Messages can be up to 1,000 characters.");
  });

  it("counts characters the way the database does (emoji are one character)", () => {
    expect(messageLength("😀".repeat(1000))).toBe(1000);
    expect(parse("😀".repeat(1000)).success).toBe(true);
    expect(parse("😀".repeat(1001)).success).toBe(false);
  });

  it("does not count a trimmed margin and counts the line breaks inside", () => {
    expect(parse(`${" ".repeat(50)}${"a".repeat(1000)}${" ".repeat(50)}`).success).toBe(true);
    expect(parse(`${"a\n".repeat(500)}b`).success).toBe(false); // 1,001 characters with the line breaks
  });

  it("normalizes line breaks and drops NUL and control characters, keeping tab and newline", () => {
    expect(normalizeMessageBody("a\r\nb\rc")).toBe("a\nb\nc");
    expect(normalizeMessageBody("a\u0000b\u0007c\u001Bd")).toBe("abcd");
    expect(normalizeMessageBody("a\tb\nc")).toBe("a\tb\nc");
  });

  it("keeps markup as text: nothing is stripped or interpreted", () => {
    const result = parse('<script>alert("x")</script> <b>hi</b> [link](javascript:alert(1))');
    expect(result.success && result.data.body).toBe('<script>alert("x")</script> <b>hi</b> [link](javascript:alert(1))');
  });

  it("rejects a body that is not text, and ids that are not uuids", () => {
    expect(sendMessageInput.safeParse({ eventId: EVENT, recipientId: OTHER, body: 42 }).success).toBe(false);
    expect(sendMessageInput.safeParse({ eventId: EVENT, recipientId: OTHER }).success).toBe(false);
    expect(sendMessageInput.safeParse({ eventId: "nope", recipientId: OTHER, body: "Hi" }).success).toBe(false);
    expect(sendMessageInput.safeParse({ eventId: EVENT, recipientId: "x' or '1'='1", body: "Hi" }).success).toBe(false);
  });

  it("does not accept a sender: the extra field is dropped", () => {
    const result = sendMessageInput.safeParse({ eventId: EVENT, recipientId: OTHER, body: "Hi", senderId: ME });
    expect(result.success && "senderId" in result.data).toBe(false);
  });

  it("refuses a huge paste before doing any work on it", () => {
    expect(parse("a".repeat(50_000)).success).toBe(false);
  });
});

describe("threadInput", () => {
  it("needs two uuids and defaults markRead to false", () => {
    const ok = threadInput.safeParse({ eventId: EVENT, otherId: OTHER });
    expect(ok.success && ok.data.markRead).toBe(false);
    expect(threadInput.safeParse({ eventId: EVENT, otherId: "x" }).success).toBe(false);
    expect(threadInput.safeParse({ eventId: EVENT, otherId: OTHER, markRead: "yes" }).success).toBe(false);
  });
});

describe("polling budget", () => {
  it("polls often enough for a message to arrive within 5 seconds, with room for the request", () => {
    expect(POLL_INTERVAL_MS).toBeLessThanOrEqual(MESSAGE_DELIVERY_BUDGET_MS - 1000);
    expect(MESSAGE_DELIVERY_BUDGET_MS).toBe(5000);
  });
});

describe("sendErrorMessage", () => {
  it("explains NW003 and the permission error without saying why", () => {
    for (const code of ["NW003", "42501"]) {
      const text = sendErrorMessage({ code });
      expect(text).toMatch(/meeting/);
      expect(text).not.toMatch(/block/i);
    }
  });

  it("explains a body that is too long or empty, and falls back to the shared messages", () => {
    expect(sendErrorMessage({ code: "23514" })).toBe("Messages can be 1 to 1,000 characters.");
    expect(sendErrorMessage({ code: "NW006" })).toMatch(/not open/);
    expect(sendErrorMessage({ code: "XX000", message: "select * from networking.messages" } as { code: string })).toBe(
      "Something went wrong. Please try again.",
    );
    expect(sendErrorMessage(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("mergeMessages", () => {
  it("orders oldest first and breaks ties by id", () => {
    const merged = mergeMessages([], [
      message("c", "2026-12-10T02:00:00Z"),
      message("b", "2026-12-10T01:00:00Z"),
      message("a", "2026-12-10T01:00:00Z"),
    ]);
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });

  it("never drops or duplicates a message when polls overlap or arrive out of order", () => {
    const first = [message("a", "2026-12-10T01:00:00Z"), message("b", "2026-12-10T01:01:00Z")];
    const newer = [...first, message("c", "2026-12-10T01:02:00Z")];
    const stale = first; // a slow response arriving after a newer one
    const merged = mergeMessages(mergeMessages(first, newer), stale);
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });

  it("lets the incoming copy win, so a message turns read", () => {
    const sent = message("a", "2026-12-10T01:00:00Z", { senderId: ME, recipientId: OTHER });
    const merged = mergeMessages([sent], [{ ...sent, readAt: "2026-12-10T01:00:05Z" }]);
    expect(merged).toHaveLength(1);
    expect(merged[0].readAt).toBe("2026-12-10T01:00:05Z");
  });

  it("does not mutate its inputs", () => {
    const current = [message("a", "2026-12-10T01:00:00Z")];
    const copy = structuredClone(current);
    mergeMessages(current, [message("b", "2026-12-10T01:01:00Z")]);
    expect(current).toEqual(copy);
  });
});

describe("unread counts", () => {
  it("counts only unread messages addressed to me", () => {
    const messages = [
      message("a", "2026-12-10T01:00:00Z"),
      message("b", "2026-12-10T01:01:00Z", { readAt: "2026-12-10T01:02:00Z" }),
      message("c", "2026-12-10T01:02:00Z", { senderId: ME, recipientId: OTHER }),
    ];
    expect(countUnread(messages, ME)).toBe(1);
    expect(countUnread(messages, OTHER)).toBe(1);
    expect(countUnread([], ME)).toBe(0);
  });

  it("sums per thread and formats the badge", () => {
    expect(totalUnread([thread("A", null, { unreadCount: 2 }), thread("B", null, { unreadCount: 3 })])).toBe(5);
    expect(totalUnread([])).toBe(0);
    expect(formatUnreadCount(7)).toBe("7");
    expect(formatUnreadCount(99)).toBe("99");
    expect(formatUnreadCount(100)).toBe("99+");
    expect(unreadLabel(1)).toBe("1 unread message");
    expect(unreadLabel(3)).toBe("3 unread messages");
  });
});

describe("sortThreads", () => {
  it("puts the newest message first and people without messages last, by name", () => {
    const sorted = sortThreads([
      thread("Zed", null),
      thread("Older", "2026-12-10T01:00:00Z"),
      thread("Ana", null),
      thread("Newest", "2026-12-10T03:00:00Z"),
    ]);
    expect(sorted.map((t) => t.name)).toEqual(["Newest", "Older", "Ana", "Zed"]);
  });

  it("is stable for equal times (by name) and does not mutate the input", () => {
    const input = [thread("B", "2026-12-10T01:00:00Z"), thread("A", "2026-12-10T01:00:00Z")];
    expect(sortThreads(input).map((t) => t.name)).toEqual(["A", "B"]);
    expect(input[0].name).toBe("B");
  });
});

describe("previewText", () => {
  it("collapses whitespace, marks my own messages and cuts long text", () => {
    expect(previewText("Hello\n\n  there", false)).toBe("Hello there");
    expect(previewText("Hello", true)).toBe("You: Hello");
    const cut = previewText("a".repeat(200), false, 20);
    expect([...cut]).toHaveLength(20);
    expect(cut.endsWith("…")).toBe(true);
  });

  it("does not split an emoji and leaves short text alone", () => {
    expect(previewText("😀".repeat(30), false, 10)).toBe(`${"😀".repeat(9)}…`);
    expect(previewText("short", false, 80)).toBe("short");
  });

  it("returns markup as text", () => {
    expect(previewText("<b>hi</b>", false)).toBe("<b>hi</b>");
  });
});

describe("formatMessageTime", () => {
  const now = new Date("2026-12-10T05:00:00Z"); // 13:00 on Dec 10 in Asia/Manila

  it("shows only the time for today in the event time zone", () => {
    expect(formatMessageTime("2026-12-10T02:42:00Z", now, "Asia/Manila")).toMatch(/^10:42\s?am$/i);
  });

  it("adds the date for another day, using the event time zone for the day boundary", () => {
    expect(formatMessageTime("2026-12-09T02:42:00Z", now, "Asia/Manila")).toMatch(/^Dec 9, 10:42\s?am$/i);
    // 17:00Z on Dec 9 is 01:00 on Dec 10 in Manila: still "today".
    expect(formatMessageTime("2026-12-09T17:00:00Z", now, "Asia/Manila")).toMatch(/^1:00\s?am$/i);
  });

  it("defaults to Asia/Manila and returns empty text for an unreadable date", () => {
    expect(formatMessageTime("2026-12-10T02:42:00Z", now)).toMatch(/^10:42\s?am$/i);
    expect(formatMessageTime("not a date", now)).toBe("");
  });
});

describe("row mapping", () => {
  it("maps a message row", () => {
    expect(
      toChatMessage({
        id: "m1",
        sender_attendee_id: ME,
        recipient_attendee_id: OTHER,
        body: "Hi",
        created_at: "2026-12-10T01:00:00Z",
        read_at: null,
      }),
    ).toEqual({ id: "m1", senderId: ME, recipientId: OTHER, body: "Hi", createdAt: "2026-12-10T01:00:00Z", readAt: null });
  });

  it("maps a thread row, treating a missing last message as not from me", () => {
    const mapped = toThread({
      other_attendee_id: OTHER,
      name: "Sample Attendee 02",
      company: "Sample Co",
      job_title: null,
      photo_path: null,
      last_body: null,
      last_from_me: null,
      last_at: null,
      unread_count: 0,
      can_send: true,
    });
    expect(mapped).toMatchObject({ otherId: OTHER, name: "Sample Attendee 02", lastBody: null, lastFromMe: false, canSend: true });
  });
});
