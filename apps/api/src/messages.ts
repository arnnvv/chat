import type { SendMessageInput } from "@chat/core/types";
import {
  isRatchetMessagePayload,
  isRatchetRecipientPayload,
  parseStoredMessagePayload,
} from "@chat/core/wire-format";
import { Hono } from "hono";

import type { MessageRow } from "@/db/rows";
import { areFriends, notify, toMessage } from "@/friends";
import { body, type Env, fail, id, limit, requireVerified } from "@/http";

const PAGE = 50;
const SYNC_PAGE = 100;
const MAX_PAYLOAD = 1024 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const messageRoutes = new Hono<Env>();

messageRoutes.post("/messages", requireVerified, async (c) => {
  const services = c.get("services");
  const { db } = services;
  const me = c.get("user").id;
  const input = (await body(c)) as Partial<SendMessageInput>;
  const senderDeviceId = id(input.senderDeviceId);
  const receiverId = id(input.receiverId);
  const { clientMessageId, payload } = input;
  if (typeof clientMessageId !== "string" || !UUID.test(clientMessageId)) {
    fail(400, "Invalid message id.");
  }
  await limit(services, `send:${me}`, 120, 60);

  const alreadySent = async () => {
    const [row] = await db<MessageRow>`
      SELECT * FROM chat_messages
      WHERE sender_id = ${me} AND client_message_id = ${clientMessageId}
    `;
    return row;
  };
  // Before any other check: a retry must succeed even if, say, a device has
  // been removed since the first attempt was stored.
  const earlier = await alreadySent();
  if (earlier) {
    return c.json(toMessage(earlier));
  }

  if (
    !isRatchetMessagePayload(payload) ||
    !Object.values(payload.recipients).every(isRatchetRecipientPayload) ||
    payload.senderDeviceId !== senderDeviceId
  ) {
    fail(400, "Only end-to-end encrypted messages are accepted.");
  }
  let content: string;
  try {
    content = JSON.stringify(payload);
  } catch {
    fail(400, "Invalid message payload.");
  }
  if (content.length > MAX_PAYLOAD) {
    fail(413, "Message is too large.");
  }
  if (!(await areFriends(services, me, receiverId))) {
    fail(403, "You can only message accepted contacts.");
  }

  const allowed = await db<{ id: number; user_id: number }>`
    SELECT id, user_id FROM chat_devices WHERE user_id IN (${me}, ${receiverId})
  `;
  if (!allowed.some((d) => d.id === senderDeviceId && d.user_id === me)) {
    fail(403, "This device is no longer registered.");
  }
  const targets = Object.keys(payload.recipients).map(Number);
  const known = new Map(allowed.map((device) => [device.id, device.user_id]));
  if (targets.length === 0 || targets.some((target) => !known.has(target))) {
    fail(400, "A device was removed while sending. Please send again.");
  }

  const [inserted] = await db<MessageRow>`
    INSERT INTO chat_messages
      (sender_id, recipient_id, content, protocol_version, client_message_id, created_at)
    VALUES (${me}, ${receiverId}, ${content}, 2, ${clientMessageId}, ${new Date()})
    ON CONFLICT (sender_id, client_message_id) DO NOTHING
    RETURNING *
  `;
  const row = inserted ?? (await alreadySent());
  if (!row) fail(502, "Could not confirm message. Try again.");

  // Ids only: ciphertext for many devices would exceed Pusher's event limit.
  const event = { id: row.id, senderId: me, recipientId: receiverId, clientMessageId };
  if (inserted) await notify(services, [me, receiverId], "message", event);
  return c.json(toMessage(row));
});

messageRoutes.get("/messages", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const contact = id(c.req.query("with"));
  if (!(await areFriends(services, me, contact))) {
    fail(403, "You are not allowed to access this chat.");
  }
  const cursor = c.req.query("before");
  // Ids are unique, unlike timestamps, so a page can't skip a message.
  const before = cursor ? id(cursor) : null;
  // Each direction reads at most one page from its index, newest first, rather
  // than the whole conversation being sorted for deep pages.
  const rows = await services.db<MessageRow>`
    (SELECT * FROM chat_messages
     WHERE sender_id = ${me} AND recipient_id = ${contact}
       AND (${before}::int IS NULL OR id < ${before})
     ORDER BY id DESC LIMIT ${PAGE + 1})
    UNION ALL
    (SELECT * FROM chat_messages
     WHERE sender_id = ${contact} AND recipient_id = ${me}
       AND (${before}::int IS NULL OR id < ${before})
     ORDER BY id DESC LIMIT ${PAGE + 1})
    ORDER BY id DESC
    LIMIT ${PAGE + 1}
  `;
  return c.json({
    messages: rows.slice(0, PAGE).reverse().map(toMessage),
    hasMore: rows.length > PAGE,
  });
});

function senderDeviceOf(content: string) {
  const payload = parseStoredMessagePayload(content);
  return isRatchetMessagePayload(payload) ? payload.senderDeviceId : null;
}

messageRoutes.get("/messages/sync", requireVerified, async (c) => {
  const me = c.get("user").id;
  const after = c.req.query("after") ?? "0";
  const from = after === "0" ? 0 : id(after);
  const { db } = c.get("services");
  const rows = await db<MessageRow>`
    SELECT * FROM chat_messages
    WHERE (sender_id = ${me} OR recipient_id = ${me}) AND id > ${from}
    ORDER BY id
    LIMIT ${SYNC_PAGE}
  `;

  // A device has its own messages already, and needs only to get past them.
  const except = c.req.query("except");
  const skipped = except === undefined ? null : id(except);

  // Large messages could otherwise exceed Vercel's response limit.
  const page: ReturnType<typeof toMessage>[] = [];
  let size = 0;
  let scanned = 0;
  let cursor = from;
  for (const row of rows) {
    if (skipped === null || row.sender_id !== me || senderDeviceOf(row.content) !== skipped) {
      size += row.content.length;
      if (page.length > 0 && size > 2 * MAX_PAYLOAD) {
        break;
      }
      page.push(toMessage(row));
    }
    scanned += 1;
    cursor = row.id;
  }
  return c.json({
    messages: page,
    cursor,
    done: rows.length < SYNC_PAGE && scanned === rows.length,
  });
});
