import {
  SEND_BATCH_LIMIT,
  type Message,
  type SendMessageInput,
  type SendMessageResult,
} from "@chat/core/types";
import {
  isRatchetMessagePayload,
  isRatchetRecipientPayload,
  parseStoredMessagePayload,
} from "@chat/core/wire-format";
import { Hono } from "hono";

import type { Services } from "@/context";
import type { MessageRow } from "@/db/rows";
import { areFriends, notify, toMessage } from "@/friends";
import { body, type Env, fail, id, requireVerified } from "@/http";

const PAGE = 50;
const SYNC_PAGE = 100;
const MAX_PAYLOAD = 1024 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const messageRoutes = new Hono<Env>();

type SendFailure = Extract<SendMessageResult, { error: string }>;

function messageHeader(input: Partial<SendMessageInput>, ordinal: number) {
  const senderDeviceId = id(input.senderDeviceId);
  const receiverId = id(input.receiverId);
  const { clientMessageId } = input;
  if (typeof clientMessageId !== "string" || !UUID.test(clientMessageId)) {
    fail(400, "Invalid message id.");
  }
  return {
    ordinal,
    client_id: clientMessageId,
    sender_device_id: senderDeviceId,
    receiver_id: receiverId,
  };
}

function prepareMessage(header: ReturnType<typeof messageHeader>, payload: unknown) {
  let content: string | null = null;
  let targets: number[] = [];
  let error: SendFailure | null = null;
  if (
    !isRatchetMessagePayload(payload) ||
    !Object.values(payload.recipients).every(isRatchetRecipientPayload) ||
    payload.senderDeviceId !== header.sender_device_id
  ) {
    error = { status: 400, error: "Only end-to-end encrypted messages are accepted." };
  } else {
    try {
      content = JSON.stringify(payload);
    } catch {
      error = { status: 400, error: "Invalid message payload." };
    }
    if (content === null) {
      return { ...header, content, targets, error };
    }
    if (content.length > MAX_PAYLOAD) {
      error = { status: 413, error: "Message is too large." };
    } else {
      targets = Object.keys(payload.recipients).map(Number);
      if (
        targets.some((target) => !Number.isInteger(target) || target <= 0 || target > 0x7fffffff)
      ) {
        targets = [];
      }
    }
  }
  return {
    ...header,
    content: error ? null : content,
    targets,
    error,
  };
}

type SerializedMessage = Omit<MessageRow, "created_at"> & { created_at: string };

type SendRow = {
  ordinal: number;
  friends: boolean;
  registered: boolean;
  valid_targets: boolean;
  inserted: boolean;
  message: SerializedMessage | null;
};

const receivedMessage = (row: SerializedMessage) =>
  toMessage({ ...row, created_at: new Date(row.created_at) });

/** Reserve quota and recognize retries before inspecting encrypted payloads.
 * Authorization and ordered insertion take one more round trip for new rows. */
async function sendMessages(services: Services, me: number, inputs: Partial<SendMessageInput>[]) {
  const headers = inputs.map((input, i) => messageHeader(input, i + 1));
  if (new Set(headers.map(({ client_id }) => client_id)).size !== headers.length) {
    fail(400, "Duplicate message id.");
  }
  const { db } = services;
  const gates = await db<{
    ordinal: number;
    under_limit: boolean;
    message: SerializedMessage | null;
  }>`
    WITH rate AS (
      INSERT INTO chat_rate_limits AS used (key, count, reset_at)
      VALUES (${`send:${me}`}, ${headers.length}, now() + interval '60 seconds')
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN used.reset_at <= now() THEN excluded.count ELSE used.count + excluded.count END,
        reset_at = CASE WHEN used.reset_at <= now() THEN excluded.reset_at ELSE used.reset_at END
      RETURNING count
    )
    SELECT r.ordinal::integer AS ordinal,
      rate.count - ${headers.length} + r.ordinal <= 120 AS under_limit,
      row_to_json(e) AS message
    FROM unnest(${headers.map(({ client_id }) => client_id)}::text[]) WITH ORDINALITY AS r(client_id, ordinal)
    CROSS JOIN rate
    LEFT JOIN chat_messages e ON e.sender_id = ${me} AND e.client_message_id = r.client_id
      AND rate.count - ${headers.length} + r.ordinal <= 120
    ORDER BY r.ordinal
  `;
  const results: (SendMessageResult | undefined)[] = Array.from({ length: headers.length });
  const prepared: ReturnType<typeof prepareMessage>[] = [];
  for (const gate of gates) {
    const index = gate.ordinal - 1;
    if (!gate.under_limit) results[index] = { status: 429, error: "Too many requests" };
    else if (gate.message) results[index] = { message: receivedMessage(gate.message) };
    else prepared.push(prepareMessage(headers[index], inputs[index].payload));
  }

  if (prepared.length === 0)
    return results.map(
      (result) =>
        result ?? { status: 502 as const, error: "Could not confirm message. Try again." },
    );
  const rows = await db<SendRow>`
    WITH requested AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(prepared)}::jsonb)
        AS r(ordinal integer, client_id text, sender_device_id integer,
          receiver_id integer, content text, targets integer[])
    ), checks AS (
      SELECT r.*,
        EXISTS (
          SELECT 1 FROM chat_friend_requests
          WHERE status = 'accepted'
            AND ((requester_id = ${me} AND recipient_id = r.receiver_id)
              OR (requester_id = r.receiver_id AND recipient_id = ${me}))
        ) AS friends,
        EXISTS (
          SELECT 1 FROM chat_devices WHERE id = r.sender_device_id AND user_id = ${me}
        ) AS registered,
        cardinality(r.targets) > 0 AND NOT EXISTS (
          SELECT 1 FROM unnest(r.targets) AS target(id)
          WHERE NOT EXISTS (
            SELECT 1 FROM chat_devices
            WHERE id = target.id AND user_id IN (${me}, r.receiver_id)
          )
        ) AS valid_targets
      FROM requested r
    ), inserted AS (
      INSERT INTO chat_messages
        (sender_id, recipient_id, content, protocol_version, client_message_id, created_at)
      SELECT ${me}, receiver_id, content, 2, client_id, now()
      FROM checks c
      WHERE content IS NOT NULL AND friends AND registered AND valid_targets
        AND NOT EXISTS (
          SELECT 1 FROM chat_messages WHERE sender_id = ${me} AND client_message_id = c.client_id
        )
      ORDER BY ordinal
      ON CONFLICT (sender_id, client_message_id) DO NOTHING
      RETURNING *
    )
    SELECT c.ordinal, c.friends, c.registered, c.valid_targets,
      i.id IS NOT NULL AS inserted,
      COALESCE(row_to_json(e), row_to_json(i)) AS message
    FROM checks c
    LEFT JOIN chat_messages e ON e.sender_id = ${me} AND e.client_message_id = c.client_id
    LEFT JOIN inserted i ON i.client_message_id = c.client_id
    ORDER BY c.ordinal
  `;

  const notifications: Message[] = [];
  for (const row of rows) {
    const index = row.ordinal - 1;
    const input = prepared.find((item) => item.ordinal === row.ordinal)!;
    if (row.message) {
      const message = receivedMessage(row.message);
      results[index] = { message };
      if (row.inserted) notifications.push(message);
    } else if (input.error) {
      results[index] = input.error;
    } else if (!row.friends) {
      results[index] = { status: 403, error: "You can only message accepted contacts." };
    } else if (!row.registered) {
      results[index] = { status: 403, error: "This device is no longer registered." };
    } else if (!row.valid_targets) {
      results[index] = {
        status: 400,
        error: "A device was removed while sending. Please send again.",
      };
    } else {
      // A concurrent retry can win the unique constraint after this statement's
      // snapshot. Read its committed row, rather than rejecting the ciphertext.
      const [earlier] = await db<MessageRow>`
        SELECT * FROM chat_messages WHERE sender_id = ${me} AND client_message_id = ${input.client_id}
      `;
      results[index] = earlier
        ? { message: toMessage(earlier) }
        : { status: 502, error: "Could not confirm message. Try again." };
    }
  }
  await notifySent(services, notifications);
  return results.map(
    (result) => result ?? { status: 502 as const, error: "Could not confirm message. Try again." },
  );
}

/** Keep individual message events, but send a burst in as few Pusher calls as possible. */
async function notifySent(services: Services, messages: Message[]) {
  const data = ({ id: messageId, senderId, recipientId, clientMessageId }: Message) => ({
    id: messageId,
    senderId,
    recipientId,
    clientMessageId,
  });
  if (messages.length === 0) return;
  if (messages.length === 1) {
    const message = messages[0];
    await notify(services, [message.senderId, message.recipientId], "message", data(message));
    return;
  }
  const events = messages.flatMap((message) =>
    [...new Set([message.senderId, message.recipientId])].map((userId) => ({
      channel: `private-user__${userId}`,
      name: "message",
      data: data(message),
    })),
  );
  const published = await Promise.allSettled(
    Array.from({ length: Math.ceil(events.length / 10) }, (_, i) =>
      services.publishBatch(events.slice(i * 10, (i + 1) * 10)),
    ),
  );
  for (const result of published) {
    if (result.status === "rejected") console.error("Realtime:", result.reason);
  }
}

messageRoutes.post("/messages", requireVerified, async (c) => {
  const input = (await body(c)) as Partial<SendMessageInput>;
  const [result] = await sendMessages(c.get("services"), c.get("user").id, [input]);
  if ("error" in result) fail(result.status, result.error);
  return c.json(result.message);
});

messageRoutes.post("/messages/batch", requireVerified, async (c) => {
  const input = await body(c);
  if (
    !Array.isArray(input.messages) ||
    !input.messages.length ||
    input.messages.length > SEND_BATCH_LIMIT ||
    input.messages.some(
      (message: unknown) => !message || typeof message !== "object" || Array.isArray(message),
    )
  ) {
    fail(400, "Invalid message batch.");
  }
  return c.json(
    await sendMessages(
      c.get("services"),
      c.get("user").id,
      input.messages as Partial<SendMessageInput>[],
    ),
  );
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
