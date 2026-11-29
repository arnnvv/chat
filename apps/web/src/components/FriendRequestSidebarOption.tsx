import { Show } from "solid-js";

import { chat } from "@/chat";
import { User } from "@/components/ui/icons";

export const FriendRequestSidebarOption = () => (
  <a
    href="/dashboard/requests"
    class="group flex items-center gap-x-3 rounded-md p-2 text-sm leading-6 font-semibold text-gray-700 hover:bg-gray-50 hover:text-cyan-600"
  >
    <div class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-[0.625rem] font-medium text-gray-400 group-hover:border-cyan-600 group-hover:text-cyan-600">
      <User class="h-4 w-4" />
    </div>
    <p class="truncate">Friend requests</p>

    <Show when={chat.requests.length > 0}>
      <div class="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">
        {chat.requests.length}
      </div>
    </Show>
  </a>
);
