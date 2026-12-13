import { Show } from "solid-js";

import { chat } from "@/chat";
import { FriendRequests } from "@/components/FriendRequests";
import { PageLoading } from "@/routes/page-loading";

export function RequestsPage() {
  return (
    <Show when={chat.loaded} fallback={<PageLoading />}>
      <main class="mx-auto w-full max-w-2xl px-4 py-8 md:px-8 md:py-10">
        <h1 class="mb-6 text-2xl font-semibold tracking-tight">Add a friend</h1>
        <div class="flex flex-col gap-2">
          <FriendRequests />
        </div>
      </main>
    </Show>
  );
}
