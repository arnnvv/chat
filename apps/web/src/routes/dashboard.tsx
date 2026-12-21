import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, Show, useContext } from "solid-js";

import { chat, clearUnseen, startChat } from "@/chat";
import { DeviceSetupCheck } from "@/components/DeviceSetupCheck";
import { FriendRequestSidebarOption } from "@/components/FriendRequestSidebarOption";
import { SidebarChatList } from "@/components/SidebarChatList";
import { UserPlus } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { UserProfileSection } from "@/components/UserProfileSection";
import { SIDEBAR_LINK } from "@/lib/utils";
import { MemberContext } from "@/session";

const SECTION_TITLE = "px-2 pb-1 text-xs font-medium text-muted-foreground";

export function DashboardLayout(props: { children: JSX.Element }) {
  const member = useContext(MemberContext);
  // Only a different person reconnects, not a new picture.
  const userId = createMemo(() => member().id);
  createEffect(userId, (id) => startChat(id));

  const location = useLocation();
  createEffect(
    () => location.pathname,
    () => clearUnseen(),
  );
  const view = createMemo(() =>
    location.pathname.startsWith("/dashboard/chat/")
      ? "chat"
      : location.pathname.replace(/\/$/, "") === "/dashboard"
        ? "home"
        : "page",
  );

  // On phones a conversation gets the whole screen, the sidebar is the home
  // screen, and other pages come before it. From md up the logo heads the
  // sidebar, and the pane beside it runs from the top of the window.
  return (
    <div class="flex h-dvh flex-col md:grid md:grid-cols-[17rem_minmax(0,1fr)] md:grid-rows-[3.5rem_minmax(0,1fr)]">
      <header class="flex h-12 shrink-0 items-center border-b px-4 md:col-start-1 md:row-start-1 md:h-14 md:border-r md:border-b-0">
        <a href="/dashboard" class="-m-1 rounded-md p-1">
          <Logo />
        </a>
      </header>
      <div
        class={[
          "flex min-h-0 flex-1 flex-col md:contents",
          { "overflow-y-auto": view() !== "chat" },
        ]}
      >
        <div
          class={[
            "flex-col border-b md:col-start-1 md:row-start-2 md:flex md:overflow-y-auto md:border-r md:border-b-0",
            view() === "chat" ? "hidden" : "flex",
          ]}
        >
          <nav class="flex flex-1 flex-col px-3 pt-2 pb-3">
            <ul class="flex flex-1 flex-col gap-6">
              <li class="flex flex-col">
                <Show when={chat.friendsLoaded} fallback={<ChatListSkeleton />}>
                  <Show when={chat.friends.length > 0}>
                    <div class={SECTION_TITLE}>Chats</div>
                    <SidebarChatList />
                  </Show>
                </Show>
              </li>
              <li>
                <div class={SECTION_TITLE}>Overview</div>
                <ul class="space-y-0.5">
                  <li>
                    <a
                      href="/dashboard/add"
                      aria-current={location.pathname === "/dashboard/add" ? "page" : undefined}
                      class={SIDEBAR_LINK}
                    >
                      <span class="flex h-8 w-8 shrink-0 items-center justify-center text-muted-foreground">
                        <UserPlus class="h-4 w-4" />
                      </span>
                      <span class="truncate">Add friend</span>
                    </a>
                  </li>
                  <li>
                    <Show
                      when={chat.requestsLoaded}
                      fallback={<Skeleton height={36} width={200} containerClass="flex-1" />}
                    >
                      <FriendRequestSidebarOption />
                    </Show>
                  </li>
                </ul>
              </li>
              <li class="mt-auto border-t pt-3">
                <UserProfileSection />
              </li>
            </ul>
          </nav>
        </div>
        <div
          class={[
            "relative min-w-0 md:col-start-2 md:row-span-2 md:row-start-1 md:h-full",
            view() === "chat" ? "flex min-h-0 flex-1 flex-col" : "md:overflow-y-auto",
            { "order-first md:order-none": view() === "page" },
          ]}
        >
          <DeviceSetupCheck>{props.children}</DeviceSetupCheck>
        </div>
      </div>
    </div>
  );
}

function Logo() {
  return (
    <svg width="32" height="32" viewBox="-100 -100 200 200" class="block">
      <defs>
        <path
          id="branch"
          d="M 0 0 L 0 -90 M 0 -20 L 20 -34 M 0 -20 L -20 -34 M 0 -40 L 20 -54 M 0 -40 L -20 -54 M 0 -60 L 20 -74 M 0 -60 L -20 -74"
          stroke="#E5C39C"
          stroke-width="5"
        />
      </defs>

      <use href="#branch" />
      <use href="#branch" transform="rotate(60)" />
      <use href="#branch" transform="rotate(120)" />
      <use href="#branch" transform="rotate(180)" />
      <use href="#branch" transform="rotate(240)" />
      <use href="#branch" transform="rotate(300)" />
    </svg>
  );
}

function ChatListSkeleton() {
  return (
    <div class="space-y-1">
      <div class={SECTION_TITLE}>Chats</div>
      <div class="flex items-center gap-3 px-2 py-1.5">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={16} width={120} />
      </div>
      <div class="flex items-center gap-3 px-2 py-1.5">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={16} width={150} />
      </div>
    </div>
  );
}
