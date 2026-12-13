import { useLocation } from "@solidjs/router";
import { Show } from "solid-js";

import { chat } from "@/chat";
import { User } from "@/components/ui/icons";
import { COUNT_BADGE, SIDEBAR_LINK } from "@/lib/utils";

export const FriendRequestSidebarOption = () => {
  const location = useLocation();
  return (
    <a
      href="/dashboard/requests"
      aria-current={location.pathname === "/dashboard/requests" ? "page" : undefined}
      class={SIDEBAR_LINK}
    >
      <span class="flex h-8 w-8 shrink-0 items-center justify-center text-muted-foreground">
        <User class="h-4 w-4" />
      </span>
      <p class="truncate">Friend requests</p>

      <Show when={chat.requests.length > 0}>
        <span class={COUNT_BADGE}>{chat.requests.length}</span>
      </Show>
    </a>
  );
};
