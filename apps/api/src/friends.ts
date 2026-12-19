import type { Friend, FriendRequestInfo } from "@chat/core/types";
import { Hono } from "hono";

import type { Services } from "@/context";
import type { MessageRow, UserRow } from "@/db/rows";
import { body, type Env, email, fail, id, limit, requireVerified } from "@/http";

const PUSHER_MAX_CHANNELS = 100;

/**
 * Tells these people's open tabs to fetch, in one call per 100 people. Fire
 * and forget would be cut off when the function returns. Only a hint: clients
 * also sync when they reconnect, so a failure is logged and nothing more.
 */
export async function notify(services: Services, userIds: number[], event: string, data: unknown) {
  const channels = [...new Set(userIds)].map((userId) => `private-user__${userId}`);
  const batches = Array.from({ length: Math.ceil(channels.length / PUSHER_MAX_CHANNELS) }, (_, i) =>
    channels.slice(i * PUSHER_MAX_CHANNELS, (i + 1) * PUSHER_MAX_CHANNELS),
  );
  try {
    await Promise.all(batches.map((batch) => services.publish(batch, event, data)));
  } catch (error) {
    console.error("Realtime:", error);
  }
}

type MessageFields = Omit<MessageRow, "protocol_version">;
type FriendPreviewRow = Omit<Friend, "lastMessage"> &
  ({ message_id: null } | (Omit<MessageFields, "id"> & { message_id: number }));

export function toMessage(row: MessageFields) {
  return {
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    content: row.content,
    clientMessageId: row.client_message_id,
    createdAt: row.created_at.toISOString(),
  };
}

export async function areFriends(services: Services, a: number, b: number) {
  const [row] = await services.db`
    SELECT id FROM chat_friend_requests
    WHERE status = 'accepted'
      AND ((requester_id = ${a} AND recipient_id = ${b})
        OR (requester_id = ${b} AND recipient_id = ${a}))
    LIMIT 1
  `;
  return row !== undefined;
}

export async function friendIds(services: Services, me: number) {
  const rows = await services.db<{ id: number }>`
    SELECT DISTINCT CASE WHEN requester_id = ${me} THEN recipient_id ELSE requester_id END AS id
    FROM chat_friend_requests
    WHERE status = 'accepted' AND (requester_id = ${me} OR recipient_id = ${me})
  `;
  return rows.map(({ id: friendId }) => friendId);
}

/** Tells everyone who encrypts for this person to look at their devices again. */
export async function notifyDevices(services: Services, me: number) {
  await notify(services, [me, ...(await friendIds(services, me))], "devices", { userId: me });
}

export const friends = new Hono<Env>();

friends.get("/friends", requireVerified, async (c) => {
  const { db } = c.get("services");
  const me = c.get("user").id;
  const rows = await db<FriendPreviewRow>`
    WITH contacts AS (
      SELECT DISTINCT CASE WHEN requester_id = ${me} THEN recipient_id ELSE requester_id END AS id
      FROM chat_friend_requests
      WHERE status = 'accepted' AND (requester_id = ${me} OR recipient_id = ${me})
    )
    SELECT u.id, u.username, u.email, u.verified, u.picture,
      m.id AS message_id, m.sender_id, m.recipient_id, m.content, m.client_message_id, m.created_at
    FROM contacts
    JOIN chat_users u ON u.id = contacts.id
    LEFT JOIN LATERAL (
      -- Read one indexed candidate in each direction, then pick the newer ID.
      (SELECT id FROM chat_messages
       WHERE sender_id = ${me} AND recipient_id = u.id
       ORDER BY id DESC LIMIT 1)
      UNION ALL
      (SELECT id FROM chat_messages
       WHERE sender_id = u.id AND recipient_id = ${me}
       ORDER BY id DESC LIMIT 1)
      ORDER BY id DESC LIMIT 1
    ) latest ON true
    LEFT JOIN chat_messages m ON m.id = latest.id
  `;
  return c.json(
    rows.map(
      ({ id: friendId, username, email: address, verified, picture, ...message }) =>
        ({
          id: friendId,
          username,
          email: address,
          verified,
          picture,
          lastMessage:
            message.message_id === null ? null : toMessage({ ...message, id: message.message_id }),
        }) satisfies Friend,
    ),
  );
});

friends.get("/friends/requests", requireVerified, async (c) => {
  const { db } = c.get("services");
  const rows = await db<FriendRequestInfo>`
    SELECT u.id, u.username, u.email, u.picture
    FROM chat_friend_requests r
    JOIN chat_users u ON u.id = r.requester_id
    WHERE r.recipient_id = ${c.get("user").id} AND r.status = 'pending'
  `;
  return c.json(rows);
});

friends.post("/friends/requests", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user");
  const address = email((await body(c)).email);
  await limit(services, `friend:${me.id}`, 30, 3600);
  const [friend] = await services.db<UserRow>`
    SELECT * FROM chat_users WHERE lower(email) = ${address}
  `;
  if (!friend) {
    fail(404, "User not found");
  }
  if (friend.id === me.id) {
    fail(400, "You can't add yourself as a friend");
  }

  await services.db.transaction(async (sql) => {
    // Serialises the two people adding each other at the same moment.
    const low = Math.min(me.id, friend.id);
    const high = Math.max(me.id, friend.id);
    await sql`SELECT pg_advisory_xact_lock(${low}::int, ${high}::int)`;
    const existing = await sql<{ status: "pending" | "accepted" }>`
      SELECT status FROM chat_friend_requests
      WHERE status IN ('pending', 'accepted')
        AND ((requester_id = ${me.id} AND recipient_id = ${friend.id})
          OR (requester_id = ${friend.id} AND recipient_id = ${me.id}))
    `;
    if (existing.some((request) => request.status === "accepted")) {
      fail(409, "You are already friends with this user");
    }
    if (existing.length > 0) {
      fail(409, "Friend request already sent");
    }
    await sql`
      INSERT INTO chat_friend_requests (requester_id, recipient_id, status)
      VALUES (${me.id}, ${friend.id}, 'pending')
    `;
  });
  await notify(services, [friend.id], "incoming_friend_request", {
    senderId: me.id,
    senderName: me.username,
    senderImage: me.picture,
  });
  return c.json({ message: "Friend request sent" });
});

for (const [action, status] of [
  ["accept", "accepted"],
  ["reject", "declined"],
] as const) {
  friends.post(`/friends/requests/:id/${action}`, requireVerified, async (c) => {
    const services = c.get("services");
    const me = c.get("user").id;
    const requester = id(c.req.param("id"));
    const updated = await services.db`
      UPDATE chat_friend_requests
      SET status = ${status}, updated_at = now()
      WHERE requester_id = ${requester} AND recipient_id = ${me} AND status = 'pending'
      RETURNING id
    `;
    if (updated.length === 0) {
      fail(404, "Friend Request not found");
    }
    if (status === "accepted") {
      await notify(services, [requester, me], "new_friend", {});
    }
    return c.json({
      message: `Friend request ${status === "accepted" ? "accepted" : "rejected"}`,
    });
  });
}
