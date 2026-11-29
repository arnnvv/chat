import { db } from "./db";
import { toUser, type User, type UserRow } from "./db/rows";

export const resolveIdstoUsers = async (ids: number[]): Promise<User[]> => {
  if (ids.length === 0) return [];
  const rows = await db<UserRow>`
    SELECT * FROM chat_users WHERE id = ANY(${ids}::int[])
  `;
  return rows.map(toUser);
};
