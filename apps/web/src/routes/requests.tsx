import { Show } from "solid-js";

import { chat } from "@/chat";
import { FriendRequests } from "@/components/FriendRequests";
import { PageLoading } from "@/routes/page-loading";

export function RequestsPage() {
  return (
    <Show when={chat.loaded} fallback={<PageLoading />}>
      <main class="pt-8">
        <h1 class="mb-8 text-5xl font-bold">Add a friend</h1>
        <div class="flex flex-col gap-4">
          <FriendRequests />
        </div>
      </main>
    </Show>
  );
}
