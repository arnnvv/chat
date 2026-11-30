import type { Friend, FriendRequestInfo, Message } from "@chat/core/types";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";

import type { Services } from "@/context";
import { friendRequests, type Message as MessageRow, messages, users } from "@/db/schema";
import { body, type Env, email, fail, id, limit, requireVerified } from "@/http";

/** Fire and forget would be cut off when the function returns. */
export async function notify(services: Services, userId: number, event: string, data: unknown) {
  try {
    await services.publish(`private-user__${userId}`, event, data);
  } catch (error) {
    // Only a hint to fetch sooner; clients also sync when they reconnect.
    console.error("Realtime:", error);
  }
}

export function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    senderId: row.senderId,
    recipientId: row.recipientId,
    content: row.content,
    clientMessageId: row.clientMessageId,
    createdAt: row.createdAt.toISOString(),
  };
}

const between = (a: number, b: number) =>
  or(
    and(eq(friendRequests.requesterId, a), eq(friendRequests.recipientId, b)),
    and(eq(friendRequests.requesterId, b), eq(friendRequests.recipientId, a)),
  );

export async function areFriends(services: Services, a: number, b: number) {
  const [row] = await services.db
    .select({ id: friendRequests.id })
    .from(friendRequests)
    .where(and(between(a, b), eq(friendRequests.status, "accepted")))
    .limit(1);
  return row !== undefined;
}

export async function friendIds(services: Services, me: number) {
  const links = await services.db
    .select()
    .from(friendRequests)
    .where(
      and(
        or(eq(friendRequests.requesterId, me), eq(friendRequests.recipientId, me)),
        eq(friendRequests.status, "accepted"),
      ),
    );
  return [...new Set(links.map((l) => (l.requesterId === me ? l.recipientId : l.requesterId)))];
}

/** Tells everyone who encrypts for this person to look at their devices again. */
export async function notifyDevices(services: Services, me: number) {
  const told = [me, ...(await friendIds(services, me))];
  await Promise.all(told.map((userId) => notify(services, userId, "devices", { userId: me })));
}

export const friends = new Hono<Env>();

friends.get("/friends", requireVerified, async (c) => {
  const { db } = c.get("services");
  const me = c.get("user").id;
  const ids = await friendIds(c.get("services"), me);
  if (ids.length === 0) {
    return c.json([] satisfies Friend[]);
  }

  // Without parameters: Postgres compares these two expressions as written.
  const low = sql`least(${messages.senderId}, ${messages.recipientId})`;
  const high = sql`greatest(${messages.senderId}, ${messages.recipientId})`;
  const [people, last] = await Promise.all([
    db.select().from(users).where(inArray(users.id, ids)),
    db
      .selectDistinctOn([low, high], { message: messages })
      .from(messages)
      .where(or(eq(messages.senderId, me), eq(messages.recipientId, me)))
      .orderBy(low, high, sql`${messages.id} DESC`),
  ]);
  const lastBy = new Map(
    last.map(({ message }) => [
      message.senderId === me ? message.recipientId : message.senderId,
      message,
    ]),
  );
  return c.json(
    people.map((user): Friend => {
      const message = lastBy.get(user.id);
      return {
        id: user.id,
        username: user.username,
        email: user.email,
        verified: user.verified,
        picture: user.picture,
        lastMessage: message ? toMessage(message) : null,
      };
    }),
  );
});

friends.get("/friends/requests", requireVerified, async (c) => {
  const rows = await c
    .get("services")
    .db.select({
      id: users.id,
      username: users.username,
      email: users.email,
      picture: users.picture,
    })
    .from(friendRequests)
    .innerJoin(users, eq(users.id, friendRequests.requesterId))
    .where(
      and(eq(friendRequests.recipientId, c.get("user").id), eq(friendRequests.status, "pending")),
    );
  return c.json(rows satisfies FriendRequestInfo[]);
});

friends.post("/friends/requests", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user");
  const address = email((await body(c)).email);
  await limit(services, `friend:${me.id}`, 30, 3600);
  const [friend] = await services.db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${address}`);
  if (!friend) {
    fail(404, "User not found");
  }
  if (friend.id === me.id) {
    fail(400, "You can't add yourself as a friend");
  }

  await services.db.transaction(async (tx) => {
    // Serialises the two people adding each other at the same moment.
    const low = Math.min(me.id, friend.id);
    const high = Math.max(me.id, friend.id);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${low}, ${high})`);
    const existing = await tx
      .select()
      .from(friendRequests)
      .where(
        and(between(me.id, friend.id), inArray(friendRequests.status, ["pending", "accepted"])),
      );
    if (existing.some((request) => request.status === "accepted")) {
      fail(409, "You are already friends with this user");
    }
    if (existing.length > 0) {
      fail(409, "Friend request already sent");
    }
    await tx.insert(friendRequests).values({
      requesterId: me.id,
      recipientId: friend.id,
      status: "pending",
    });
  });
  await notify(services, friend.id, "incoming_friend_request", {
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
    const updated = await services.db
      .update(friendRequests)
      .set({ status, updatedAt: new Date() })
      .where(
        and(
          eq(friendRequests.requesterId, requester),
          eq(friendRequests.recipientId, me),
          eq(friendRequests.status, "pending"),
        ),
      )
      .returning({ id: friendRequests.id });
    if (updated.length === 0) {
      fail(404, "Friend Request not found");
    }
    if (status === "accepted") {
      await Promise.all(
        [requester, me].map((userId) => notify(services, userId, "new_friend", {})),
      );
    }
    return c.json({
      message: `Friend request ${status === "accepted" ? "accepted" : "rejected"}`,
    });
  });
}
