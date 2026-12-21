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
    <div class="w-full max-w-2xl px-3 py-6 md:px-6 md:py-8">
      <h1 class="mb-6 text-2xl font-semibold tracking-tight">Recent chats</h1>
      <Show when={chat.friendsLoaded} fallback={<RecentChatsSkeleton />}>
        <RecentChats />
      </Show>
    </div>
  );
}

function RecentChats() {
  const member = useContext(MemberContext);
  return (
    <div class="divide-y border-y">
      <For
        each={chat.friends}
        keyed={(friend) => friend.id}
        fallback={<p class="py-3 text-sm text-muted-foreground">Nothing to show here...</p>}
      >
        {(friend) => (
          <div class="relative hover:bg-accent">
            <div class="pointer-events-none absolute inset-y-0 right-1 flex items-center">
              <ChevronRight class="h-5 w-5 text-muted-foreground" />
            </div>
            <a
              href={`/dashboard/chat/${chatIdFor(member().id, friend().id)}`}
              class="relative flex items-center gap-3 py-3 pr-8 -outline-offset-2"
            >
              <Avatar class="h-10 w-10" src={friend().picture || "/default-avatar.png"}>
                {initial(friend())}
              </Avatar>
              <RecentChatPreview friend={friend()} />
            </a>
          </div>
        )}
      </For>
    </div>
  );
}

function RecentChatsSkeleton() {
  return (
    <div class="space-y-3">
      <Skeleton height={75} count={3} />
    </div>
  );
}
