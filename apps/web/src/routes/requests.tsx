import { Show } from "solid-js";

import { chat } from "@/chat";
import { FriendRequests } from "@/components/FriendRequests";
import { PageLoading } from "@/routes/page-loading";

export function RequestsPage() {
  return (
    <Show when={chat.requestsLoaded} fallback={<PageLoading />}>
      <main class="w-full max-w-2xl px-3 py-6 md:px-6 md:py-8">
        <h1 class="mb-6 text-2xl font-semibold tracking-tight">Add a friend</h1>
        <div class="flex flex-col border-t">
          <FriendRequests />
        </div>
      </main>
    </Show>
  );
}
