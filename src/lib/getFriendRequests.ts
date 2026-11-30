import { db } from "./db";
import {
  type FriendRequest,
  type FriendRequestRow,
  toFriendRequest,
} from "./db/rows";

export const getFriendRequests = async (
  id: number,
): Promise<FriendRequest[]> => {
  const rows = await db<FriendRequestRow>`
    SELECT * FROM chat_friend_requests
    WHERE recipient_id = ${id} AND status = 'pending'
  `;
  return rows.map(toFriendRequest);
};
