import { chatIdFor } from "@chat/core/types";
import { createMemo, For, Show, useContext } from "solid-js";

import { chat } from "@/chat";
import { Avatar } from "@/components/ui/avatar";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

export const SidebarChatList = () => {
  const member = useContext(MemberContext);
  const sorted = createMemo(() =>
    chat.friends.toSorted((a, b) => a.username.localeCompare(b.username)),
  );

  return (
    <ul class="-mx-2 max-h-100 space-y-1 overflow-y-auto">
      <For each={sorted()} keyed={(friend) => friend.id}>
        {(friend) => (
          <li>
            <a
              href={`/dashboard/chat/${chatIdFor(member().id, friend().id)}`}
              class="group flex items-center gap-x-3 rounded-md p-2 text-sm leading-6 font-semibold text-gray-700 hover:bg-gray-50 hover:text-cyan-400"
            >
              <Avatar src={friend().picture || ""}>{initial(friend())}</Avatar>
              {friend().username || friend().email}{" "}
              <Show when={chat.unseen[friend().id]}>
                {(count) => (
                  <div class="flex h-5 w-5 items-center justify-center rounded-full border-r-cyan-400 bg-cyan-400 text-xs font-medium text-white">
                    {count()}
                  </div>
                )}
              </Show>
            </a>
          </li>
        )}
      </For>
    </ul>
  );
};
