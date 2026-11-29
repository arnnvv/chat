import type { SafeUserWithDevices } from "../safe-user";
import { db } from ".";
import { toUser, type User, type UserRow } from "./rows";

export async function findUserById(id: number): Promise<User | undefined> {
  const rows = await db<UserRow>`SELECT * FROM chat_users WHERE id = ${id}`;
  return rows.map(toUser)[0];
}

export async function findUserByEmail(
  email: string,
): Promise<User | undefined> {
  const rows =
    await db<UserRow>`SELECT * FROM chat_users WHERE email = ${email}`;
  return rows.map(toUser)[0];
}

/** Only what other people may see. */
export async function findUsersWithDevices(
  ids: number[],
): Promise<SafeUserWithDevices[]> {
  return db<SafeUserWithDevices>`
    SELECT
      u.id,
      u.username,
      u.email,
      u.verified,
      u.picture,
      COALESCE(d.devices, '[]'::jsonb) AS devices
    FROM chat_users u
    LEFT JOIN (
      SELECT
        user_id,
        JSONB_AGG(
          JSONB_BUILD_OBJECT(
            'id', id,
            'userId', user_id,
            'publicKey', public_key,
            'identitySigningPublicKey', identity_signing_public_key,
            'name', name
          ) ORDER BY id
        ) AS devices
      FROM chat_devices
      WHERE user_id = ANY(${ids}::int[])
      GROUP BY user_id
    ) d ON d.user_id = u.id
    WHERE u.id = ANY(${ids}::int[])
  `;
}

export async function findUserWithDevices(
  id: number,
): Promise<SafeUserWithDevices | undefined> {
  return (await findUsersWithDevices([id]))[0];
}

export async function areFriends(a: number, b: number): Promise<boolean> {
  const rows = await db`
    SELECT id FROM chat_friend_requests
    WHERE status = 'accepted'
      AND ((requester_id = ${a} AND recipient_id = ${b})
        OR (requester_id = ${b} AND recipient_id = ${a}))
    LIMIT 1
  `;
  return rows.length > 0;
}
