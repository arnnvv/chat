import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import Skeleton from "react-loading-skeleton";
import { getCurrentSession } from "@/actions";
import { RecentChatPreview } from "@/components/RecentChatPreview";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { findUserWithDevices } from "@/lib/db/queries";
import {
  type FriendWithLastMsg,
  getFriendsWithLastMessage,
} from "@/lib/getFriends";
import { chatHrefConstructor } from "@/lib/utils";

export async function RecentChats() {
  const { user } = await getCurrentSession();
  if (!user) return redirect("/login");

  const friendsWithLastMsg: FriendWithLastMsg[] =
    await getFriendsWithLastMessage(user.id);

  const sessionUserWithDevices = await findUserWithDevices(user.id);

  if (!sessionUserWithDevices) return redirect("/login");

  if (friendsWithLastMsg.length === 0) {
    return <p className="text-hint">Nothing to show here...</p>;
  }

  return friendsWithLastMsg.map((friend) => (
    <div key={friend.id} className="recent-chat">
      <div className="recent-chat-arrow">
        <ChevronRight className="recent-chat-arrow-icon" />
      </div>
      <Link
        href={`/dashboard/chat/${chatHrefConstructor(user.id, friend.id)}`}
        className="recent-chat-link"
      >
        <div className="recent-chat-avatar">
          <div className="avatar-frame-sm">
            <Avatar className="avatar-sm">
              <AvatarImage src={friend?.picture || "/default-avatar.png"} />
              <AvatarFallback>
                {friend.username ? friend.username[0] : friend.email[0]}
              </AvatarFallback>
            </Avatar>
          </div>
        </div>
        <RecentChatPreview
          lastMessage={friend.lastMessage}
          sessionUser={sessionUserWithDevices}
          friend={friend}
        />
      </Link>
    </div>
  ));
}

export function RecentChatsSkeleton() {
  return (
    <div className="stack-3">
      <Skeleton height={75} count={3} />
    </div>
  );
}
