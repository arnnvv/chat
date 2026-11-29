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
    <ul class="sidebar-chats">
      <For each={sorted()} keyed={(friend) => friend.id}>
        {(friend) => (
          <li>
            <a href={`/dashboard/chat/${chatIdFor(member().id, friend().id)}`} class="sidebar-chat">
              <Avatar src={friend().picture || ""}>{initial(friend())}</Avatar>
              {friend().username || friend().email}{" "}
              <Show when={chat.unseen[friend().id]}>
                {(count) => <div class="sidebar-chat-unseen">{count()}</div>}
              </Show>
            </a>
          </li>
        )}
      </For>
    </ul>
  );
};
