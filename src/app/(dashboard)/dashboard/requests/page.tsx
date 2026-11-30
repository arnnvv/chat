import { redirect } from "next/navigation";
import type { JSX } from "react";
import { getCurrentSession } from "@/actions";
import { FriendRequests } from "@/components/FriendRequests";
import type { FriendRequest, User } from "@/lib/db/rows";
import { getFriendRequests } from "@/lib/getFriendRequests";
import { resolveIdstoUsers } from "@/lib/resolveIdsToUsers";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function page() {
  const { user } = await getCurrentSession();
  if (!user) return redirect("/login");
  const incoming_friend_requests: FriendRequest[] = await getFriendRequests(
    user.id,
  );
  const ids: number[] = incoming_friend_requests.map((req) => req.requesterId);
  const users: User[] = await resolveIdstoUsers(ids);

  const incommingFriendReqUsers = users.map((user: User) => {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
    };
  });
  return (
    <main className="page-section">
      <h1 className="page-title">Add a friend</h1>
      <div className="requests">
        <FriendRequests
          incommingFriendReqs={incommingFriendReqUsers}
          sessionId={user.id}
        />
      </div>
    </main>
  );
}
