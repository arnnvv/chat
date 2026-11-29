import { chatIdFor, type SafeUser } from "@chat/core/types";
import { ChevronRight } from "lucide-react";
import Skeleton from "react-loading-skeleton";
import { useChat } from "@/chat";
import { RecentChatPreview } from "@/components/RecentChatPreview";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Link } from "@/lib/navigation";

export function RecentChatsPage({ user }: { user: SafeUser }) {
  return (
    <div className="container py-12">
      <h1 className="font-bold text-5xl mb-8">Recent chats</h1>
      <RecentChats user={user} />
    </div>
  );
}

function RecentChats({ user }: { user: SafeUser }) {
  const { friends, loaded } = useChat();
  if (!loaded) return <RecentChatsSkeleton />;
  if (friends.length === 0) {
    return <p className="text-sm text-zinc-500">Nothing to show here...</p>;
  }

  return friends.map((friend) => (
    <div
      key={friend.id}
      className="relative bg-zinc-50 border border-zinc-200 p-3 rounded-md mb-2"
    >
      <div className="absolute right-4 inset-y-0 flex items-center">
        <ChevronRight className="h-7 w-7 text-zinc-400" />
      </div>
      <Link
        href={`/dashboard/chat/${chatIdFor(user.id, friend.id)}`}
        className="relative sm:flex"
      >
        <div className="mb-4 flex-shrink-0 sm:mb-0 sm:mr-4">
          <div className="relative h-6 w-6">
            <Avatar className="w-8 h-8">
              <AvatarImage src={friend?.picture || "/default-avatar.png"} />
              <AvatarFallback>
                {friend.username ? friend.username[0] : friend.email[0]}
              </AvatarFallback>
            </Avatar>
          </div>
        </div>
        <RecentChatPreview
          lastMessage={friend.lastMessage}
          sessionUser={user}
          friend={friend}
        />
      </Link>
    </div>
  ));
}

function RecentChatsSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton height={75} count={3} />
    </div>
  );
}
