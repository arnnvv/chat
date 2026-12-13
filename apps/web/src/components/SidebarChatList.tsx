import { chatIdFor } from "@chat/core/types";
import { useLocation } from "@solidjs/router";
import { createMemo, For, Show, useContext } from "solid-js";

import { chat } from "@/chat";
import { Avatar } from "@/components/ui/avatar";
import { COUNT_BADGE, initial, SIDEBAR_LINK } from "@/lib/utils";
import { MemberContext } from "@/session";

export const SidebarChatList = () => {
  const member = useContext(MemberContext);
  const location = useLocation();
  const sorted = createMemo(() =>
    chat.friends.toSorted((a, b) => a.username.localeCompare(b.username)),
  );

  return (
    <ul class="space-y-0.5">
      <For each={sorted()} keyed={(friend) => friend.id}>
        {(friend) => {
          const href = () => `/dashboard/chat/${chatIdFor(member().id, friend().id)}`;
          return (
            <li>
              <a
                href={href()}
                aria-current={location.pathname === href() ? "page" : undefined}
                class={SIDEBAR_LINK}
              >
                <Avatar class="h-8 w-8" src={friend().picture || ""}>
                  {initial(friend())}
                </Avatar>
                <span class="truncate">{friend().username || friend().email}</span>{" "}
                <Show when={chat.unseen[friend().id]}>
                  {(count) => <span class={COUNT_BADGE}>{count()}</span>}
                </Show>
              </a>
            </li>
          );
        }}
      </For>
    </ul>
  );
};
