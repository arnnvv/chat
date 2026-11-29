import { Show } from "solid-js";

import { chat } from "@/chat";
import { User } from "@/components/ui/icons";

export const FriendRequestSidebarOption = () => (
  <a href="/dashboard/requests" class="sidebar-requests">
    <div class="sidebar-requests-icon">
      <User class="icon-4" />
    </div>
    <p class="truncate">Friend requests</p>

    <Show when={chat.requests.length > 0}>
      <div class="sidebar-requests-count">{chat.requests.length}</div>
    </Show>
  </a>
);
