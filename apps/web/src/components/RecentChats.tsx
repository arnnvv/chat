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
    <div class="container py-12">
      <h1 class="mb-8 text-5xl font-bold">Recent chats</h1>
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
      fallback={<p class="text-sm text-zinc-500">Nothing to show here...</p>}
    >
      {(friend) => (
        <div class="relative mb-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
          <div class="absolute inset-y-0 right-4 flex items-center">
            <ChevronRight class="h-7 w-7 text-zinc-400" />
          </div>
          <a
            href={`/dashboard/chat/${chatIdFor(member().id, friend().id)}`}
            class="relative sm:flex"
          >
            <div class="mb-4 shrink-0 sm:mr-4 sm:mb-0">
              <div class="relative h-6 w-6">
                <Avatar class="h-8 w-8" src={friend().picture || "/default-avatar.png"}>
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
    <div class="space-y-3">
      <Skeleton height={75} count={3} />
    </div>
  );
}
