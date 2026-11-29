import { User } from "lucide-react";

import { useChat } from "@/chat";
import { Link } from "@/lib/navigation";

export const FriendRequestSidebarOption = () => {
  const unsceenReq = useChat().requests.length;

  return (
    <Link
      href="/dashboard/requests"
      className="group flex items-center gap-x-3 rounded-md p-2 text-sm leading-6 font-semibold text-gray-700 hover:bg-gray-50 hover:text-cyan-600"
    >
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-[0.625rem] font-medium text-gray-400 group-hover:border-cyan-600 group-hover:text-cyan-600">
        <User className="h-4 w-4" />
      </div>
      <p className="truncate">Friend requests</p>

      {unsceenReq > 0 ? (
        <div className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">
          {unsceenReq}
        </div>
      ) : null}
    </Link>
  );
};
