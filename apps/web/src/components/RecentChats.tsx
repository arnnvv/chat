import { chatIdFor } from "@chat/core/types";
import { For, Show, useContext } from "solid-js";

import { chat } from "@/chat";
import { RecentChatPreview } from "@/components/RecentChatPreview";
import { Avatar } from "@/components/ui/avatar";
import { ChevronRight } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

export function RecentChatsPage() {
  return (
    <div class="container recent-chats">
      <h1 class="page-title">Recent chats</h1>
      <Show when={chat.loaded} fallback={<RecentChatsSkeleton />}>
        <RecentChats />
      </Show>
    </div>
  );
}

function RecentChats() {
  const member = useContext(MemberContext);
  return (
    <For
      each={chat.friends}
      keyed={(friend) => friend.id}
      fallback={<p class="text-hint">Nothing to show here...</p>}
    >
      {(friend) => (
        <div class="recent-chat">
          <div class="recent-chat-arrow">
            <ChevronRight class="recent-chat-arrow-icon" />
          </div>
          <a
            href={`/dashboard/chat/${chatIdFor(member().id, friend().id)}`}
            class="recent-chat-link"
          >
            <div class="recent-chat-avatar">
              <div class="avatar-frame-sm">
                <Avatar class="avatar-sm" src={friend().picture || "/default-avatar.png"}>
                  {initial(friend())}
                </Avatar>
              </div>
            </div>
            <RecentChatPreview friend={friend()} />
          </a>
        </div>
      )}
    </For>
  );
}

function RecentChatsSkeleton() {
  return (
    <div class="stack-3">
      <Skeleton height={75} count={3} />
    </div>
  );
}
