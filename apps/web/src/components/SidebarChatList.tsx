import { chatIdFor } from "@chat/core/types";

import { useChat } from "@/chat";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Link } from "@/lib/navigation";

export const SidebarChatList = ({ sessionId }: { sessionId: number }) => {
  const { friends, unseen } = useChat();

  return (
    <ul className="-mx-2 max-h-[25rem] space-y-1 overflow-y-auto">
      {[...friends]
        .sort((a, b) => a.username.localeCompare(b.username))
        .map((friend) => {
          const unseenMsgCount = unseen[friend.id] || 0;
          return (
            <li key={friend.id}>
              <Link
                href={`/dashboard/chat/${chatIdFor(sessionId, friend.id)}`}
                className="group flex items-center gap-x-3 rounded-md p-2 text-sm leading-6 font-semibold text-gray-700 hover:bg-gray-50 hover:text-cyan-400"
              >
                <Avatar>
                  <AvatarImage src={friend.picture || ""} />
                  <AvatarFallback>
                    {friend.username ? friend.username[0] : friend.email[0]}
                  </AvatarFallback>
                </Avatar>
                {friend.username ? friend.username : friend.email}{" "}
                {unseenMsgCount > 0 && (
                  <div className="flex h-5 w-5 items-center justify-center rounded-full border-r-cyan-400 bg-cyan-400 text-xs font-medium text-white">
                    {unseenMsgCount}
                  </div>
                )}
              </Link>
            </li>
          );
        })}
    </ul>
  );
};
