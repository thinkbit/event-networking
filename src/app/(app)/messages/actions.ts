"use server";

import { requireUser } from "@/lib/auth/session";
import { canMessage, loadThreadMessages, markThreadRead, myAttendeeId } from "@/lib/attendee/messages";
import { errorMessage } from "@/lib/domain/errors";
import {
  sendErrorMessage,
  sendMessageInput,
  threadInput,
  type ChatMessage,
} from "@/lib/domain/messages";
import { firstIssue } from "@/lib/domain/tag-input";
import { createClient } from "@/lib/supabase/server";

export type ThreadSnapshot = { ok: true; messages: ChatMessage[]; canSend: boolean } | { ok: false; error: string };

const NOT_ALLOWED = errorMessage({ code: "NW003" });

/**
 * The newest messages of one thread plus whether the caller may still send (polled every few seconds
 * by the open thread). With `markRead` it also marks what the other person sent as read, so opening
 * a thread drops its unread count. Input is validated with zod; "me" is the caller's own joined row
 * in that event, never an id from the client, and RLS limits every read and write to the two people.
 */
export async function pollThread(input: { eventId: string; otherId: string; markRead?: boolean }): Promise<ThreadSnapshot> {
  await requireUser();
  const parsed = threadInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { eventId, otherId, markRead } = parsed.data;

  const me = await myAttendeeId(eventId);
  if (!me || me === otherId) return { ok: false, error: NOT_ALLOWED };

  try {
    if (markRead) await markThreadRead(eventId, me, otherId);
    const [messages, canSend] = await Promise.all([loadThreadMessages(eventId, me, otherId), canMessage(me, otherId)]);
    return { ok: true, messages, canSend };
  } catch {
    return { ok: false, error: errorMessage(null) };
  }
}

/**
 * Sends one message. The sender is the signed-in attendee (derived by the database from the
 * session), the body is validated here (1 to 1,000 characters, plain text) and again by the database,
 * and networking.send_message() answers NW003 unless a non-cancelled meeting exists and there is no
 * block. Returns the fresh thread so the sender sees their message at once.
 */
export async function sendMessage(input: { eventId: string; recipientId: string; body: string }): Promise<ThreadSnapshot> {
  await requireUser();
  const parsed = sendMessageInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { eventId, recipientId, body } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("send_message", { p_recipient: recipientId, p_body: body });
  if (error) return { ok: false, error: sendErrorMessage(error) };

  return pollThread({ eventId, otherId: recipientId, markRead: true });
}
