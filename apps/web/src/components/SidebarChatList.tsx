import { chatIdFor } from "@chat/core/types";

import { useChat } from "@/chat";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Link } from "@/lib/navigation";

export const SidebarChatList = ({ sessionId }: { sessionId: number }) => {
  const { friends, unseen } = useChat();

  return (
    <ul className="max-h-[25rem] overflow-y-auto -mx-2 space-y-1">
      {[...friends]
        .sort((a, b) => a.username.localeCompare(b.username))
        .map((friend) => {
          const unseenMsgCount = unseen[friend.id] || 0;
          return (
            <li key={friend.id}>
              <Link
                href={`/dashboard/chat/${chatIdFor(sessionId, friend.id)}`}
                className="text-gray-700 hover:text-cyan-400 hover:bg-gray-50 group flex items-center gap-x-3 rounded-md p-2 text-sm leading-6 font-semibold"
              >
                <Avatar>
                  <AvatarImage src={friend.picture || ""} />
                  <AvatarFallback>
                    {friend.username ? friend.username[0] : friend.email[0]}
                  </AvatarFallback>
                </Avatar>
                {friend.username ? friend.username : friend.email}{" "}
                {unseenMsgCount > 0 && (
                  <div className="border-r-cyan-400 font-medium text-xs w-5 h-5 rounded-full flex justify-center items-center bg-cyan-400 text-white">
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
