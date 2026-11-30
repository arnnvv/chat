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
    <div class="flex h-screen w-full">
      <div class="flex h-full w-full max-w-xs grow flex-col gap-y-5 overflow-y-auto border-r border-gray-200 bg-white px-6">
        <a href="/dashboard" class="flex h-16 shrink-10 items-center">
          <Logo />
        </a>

        <nav class="flex flex-1 flex-col">
          <ul class="flex flex-1 flex-col gap-y-7">
            <li>
              <Show when={chat.loaded} fallback={<ChatListSkeleton />}>
                <Show when={chat.friends.length > 0}>
                  <div class="text-xs leading-6 font-semibold text-gray-400">Chats</div>
                  <SidebarChatList />
                </Show>
              </Show>
            </li>
            <li>
              <div class="text-xs leading-6 font-semibold text-gray-400">Overview</div>
              <ul class="-mx-2 mt-2 space-y-1">
                <li>
                  <a
                    href="/dashboard/add"
                    class="group flex gap-3 rounded-md p-2 text-sm leading-6 font-semibold text-gray-700 hover:bg-gray-50 hover:text-cyan-500"
                  >
                    <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-[0.625rem] font-medium text-gray-400 group-hover:border-b group-hover:text-cyan-500">
                      <UserPlus class="h-4 w-4" />
                    </span>
                    <span class="truncate">Add friend</span>
                  </a>
                </li>
                <li>
                  <Show
                    when={chat.loaded}
                    fallback={<Skeleton height={36} width={200} containerClass="flex-1" />}
                  >
                    <FriendRequestSidebarOption />
                  </Show>
                </li>
              </ul>
            </li>
            <li class="-mx-6 mt-auto flex flex-1 items-center gap-x-4 px-6 py-3 text-sm leading-6 font-semibold text-gray-900">
              <UserProfileSection />
            </li>
          </ul>
        </nav>
      </div>
      <DeviceSetupCheck>
        <aside class="container max-h-screen w-full py-16 md:py-12">{props.children}</aside>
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
    <div class="space-y-2">
      <div class="text-xs leading-6 font-semibold text-gray-400">Chats</div>
      <div class="flex items-center gap-x-3 p-2">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={20} width={120} />
      </div>
      <div class="flex items-center gap-x-3 p-2">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={20} width={150} />
      </div>
    </div>
  );
}
