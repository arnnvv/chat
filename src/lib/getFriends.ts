import { db } from "./db";
import { findUsersWithDevices } from "./db/queries";
import type { Message } from "./db/rows";
import type { SafeUserWithDevices } from "./safe-user";

export type UserWithDevices = SafeUserWithDevices;

export const getFriends = async (id: number): Promise<UserWithDevices[]> => {
  const rows = await db<{ id: number }>`
    SELECT DISTINCT
      CASE WHEN requester_id = ${id} THEN recipient_id ELSE requester_id END AS id
    FROM chat_friend_requests
    WHERE status = 'accepted' AND (requester_id = ${id} OR recipient_id = ${id})
  `;

  if (rows.length === 0) {
    return [];
  }

  return findUsersWithDevices(rows.map((row) => row.id));
};

export interface FriendWithLastMsg extends UserWithDevices {
  lastMessage: Message;
}

export const getFriendsWithLastMessage = async (
  userId: number,
): Promise<FriendWithLastMsg[]> => {
  const friendsWithMessages = await db<any>`
    WITH user_friends AS (
      SELECT
        CASE
          WHEN requester_id = ${userId} THEN recipient_id
          ELSE requester_id
        END AS friend_id
      FROM chat_friend_requests
      WHERE (requester_id = ${userId} OR recipient_id = ${userId})
        AND status = 'accepted'
    ),
    ranked_messages AS (
      SELECT
        m.*,
        ROW_NUMBER() OVER (
          PARTITION BY
            CASE
              WHEN m.sender_id = ${userId} THEN m.recipient_id
              ELSE m.sender_id
            END
          ORDER BY m.created_at DESC
        ) as rn
      FROM chat_messages m
      WHERE m.sender_id = ${userId} OR m.recipient_id = ${userId}
    )
    SELECT
      f.friend_id,
      u.username,
      u.email,
      u.verified,
      u.picture,
      lm.id as "lastMessageId",
      lm.sender_id as "lastMessageSenderId",
      lm.recipient_id as "lastMessageRecipientId",
      lm.content as "lastMessageContent",
      lm.protocol_version as "lastMessageProtocolVersion",
      lm.created_at as "lastMessageCreatedAt",
      (
        SELECT JSON_AGG(
          JSON_BUILD_OBJECT(
            'id', d.id,
            'userId', d.user_id,
            'publicKey', d.public_key,
            'identitySigningPublicKey', d.identity_signing_public_key,
            'name', d.name
          )
        )
        FROM chat_devices d
        WHERE d.user_id = f.friend_id
      ) as devices
    FROM user_friends f
    JOIN chat_users u ON f.friend_id = u.id
    LEFT JOIN ranked_messages lm ON (
      (lm.sender_id = ${userId} AND lm.recipient_id = f.friend_id) OR
      (lm.sender_id = f.friend_id AND lm.recipient_id = ${userId})
    ) AND lm.rn = 1
  `;

  if (!friendsWithMessages.length) return [];

  const result: FriendWithLastMsg[] = friendsWithMessages.map((row: any) => ({
    id: row.friend_id,
    username: row.username,
    email: row.email,
    verified: row.verified,
    picture: row.picture,
    devices: row.devices || [],
    lastMessage: row.lastMessageId
      ? {
          id: row.lastMessageId,
          senderId: row.lastMessageSenderId,
          recipientId: row.lastMessageRecipientId,
          content: row.lastMessageContent,
          protocolVersion: row.lastMessageProtocolVersion ?? 2,
          createdAt: new Date(row.lastMessageCreatedAt),
        }
      : {
          id: -1,
          senderId: -1,
          recipientId: -1,
          content: " ",
          protocolVersion: 2,
          createdAt: new Date(0),
        },
  }));

  return result;
};
