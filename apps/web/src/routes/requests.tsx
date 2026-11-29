import { Show } from "solid-js";

import { chat } from "@/chat";
import { FriendRequests } from "@/components/FriendRequests";
import { PageLoading } from "@/routes/page-loading";

export function RequestsPage() {
  return (
    <Show when={chat.loaded} fallback={<PageLoading />}>
      <main class="page-section">
        <h1 class="page-title">Add a friend</h1>
        <div class="requests">
          <FriendRequests />
        </div>
      </main>
    </Show>
  );
}
