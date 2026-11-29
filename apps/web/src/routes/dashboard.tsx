import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, Show, useContext } from "solid-js";

import { chat, startChat } from "@/chat";
import { DeviceSetupCheck } from "@/components/DeviceSetupCheck";
import { FriendRequestSidebarOption } from "@/components/FriendRequestSidebarOption";
import { SidebarChatList } from "@/components/SidebarChatList";
import { UserPlus } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { UserProfileSection } from "@/components/UserProfileSection";
import { MemberContext } from "@/session";

export function DashboardLayout(props: { children: JSX.Element }) {
  const member = useContext(MemberContext);
  // Only a different person reconnects, not a new picture.
  const userId = createMemo(() => member().id);
  createEffect(userId, (id) => startChat(id));

  return (
    <div class="dashboard">
      <div class="sidebar">
        <a href="/dashboard" class="sidebar-logo">
          <Logo />
        </a>

        <nav class="sidebar-nav">
          <ul class="sidebar-sections">
            <li>
              <Show when={chat.loaded} fallback={<ChatListSkeleton />}>
                <Show when={chat.friends.length > 0}>
                  <div class="sidebar-heading">Chats</div>
                  <SidebarChatList />
                </Show>
              </Show>
            </li>
            <li>
              <div class="sidebar-heading">Overview</div>
              <ul class="sidebar-links">
                <li>
                  <a href="/dashboard/add" class="sidebar-link">
                    <span class="sidebar-link-icon">
                      <UserPlus class="icon-4" />
                    </span>
                    <span class="truncate">Add friend</span>
                  </a>
                </li>
                <li>
                  <Show
                    when={chat.loaded}
                    fallback={<Skeleton height={36} width={200} containerClass="sidebar-grow" />}
                  >
                    <FriendRequestSidebarOption />
                  </Show>
                </li>
              </ul>
            </li>
            <li class="sidebar-profile">
              <UserProfileSection />
            </li>
          </ul>
        </nav>
      </div>
      <DeviceSetupCheck>
        <aside class="container dashboard-main">{props.children}</aside>
      </DeviceSetupCheck>
    </div>
  );
}

function Logo() {
  return (
    <svg width="50" height="50" viewBox="-100 -100 200 200">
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
    <div class="stack-2">
      <div class="sidebar-heading">Chats</div>
      <div class="sidebar-skeleton">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={20} width={120} />
      </div>
      <div class="sidebar-skeleton">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={20} width={150} />
      </div>
    </div>
  );
}
