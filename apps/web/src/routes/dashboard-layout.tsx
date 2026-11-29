import "react-loading-skeleton/dist/skeleton.css";
import type { SafeUser } from "@chat/core/types";
import { type ReactNode, useEffect } from "react";
import Skeleton from "react-loading-skeleton";
import { startChat, useChat } from "@/chat";
import { DeviceSetupCheck } from "@/components/DeviceSetupCheck";
import { FriendRequestSidebarOption } from "@/components/FriendRequestSidebarOption";
import { type Icon, Icons } from "@/components/Icons";
import { SidebarChatList } from "@/components/SidebarChatList";
import { UserProfileSection } from "@/components/UserProfileSection";
import { Link } from "@/lib/navigation";

const sidebarNav: { id: number; name: string; href: string; Icon: Icon }[] = [
  { id: 1, name: "Add friend", href: "/dashboard/add", Icon: "UserPlus" },
];

export function DashboardLayout({
  user,
  children,
}: {
  user: SafeUser;
  children: ReactNode;
}) {
  useEffect(() => startChat(user), [user]);
  const { friends, loaded } = useChat();

  return (
    <div className="w-full flex h-screen">
      <div className="flex h-full w-full max-w-xs grow flex-col gap-y-5 overflow-y-auto border-r border-gray-200 bg-white px-6">
        <Link href="/dashboard" className="flex h-16 shrink-10 items-center">
          <Icons.Logo className="h-8 w-auto text-cyan-400" />
        </Link>

        <nav className="flex flex-1 flex-col">
          <ul className="flex flex-1 flex-col gap-y-7">
            <li>
              {!loaded ? (
                <ChatListSkeleton />
              ) : (
                friends.length > 0 && (
                  <>
                    <div className="text-xs font-semibold leading-6 text-gray-400">
                      Chats
                    </div>
                    <SidebarChatList sessionId={user.id} />
                  </>
                )
              )}
            </li>
            <li>
              <div className="text-xs font-semibold leading-6 text-gray-400">
                Overview
              </div>
              <ul className="-mx-2 mt-2 space-y-1">
                {sidebarNav.map((opn) => {
                  const Icon = Icons[opn.Icon];
                  return (
                    <li key={opn.id}>
                      <Link
                        href={opn.href}
                        className="text-gray-700 hover:text-cyan-500 hover:bg-gray-50 group flex gap-3 rounded-md p-2 text-sm leading-6 font-semibold"
                      >
                        <span className="text-gray-400 border-gray-200 group-hover:border-b group-hover:text-cyan-500 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border text-[0.625rem] font-medium bg-white">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="truncate">{opn.name}</span>
                      </Link>
                    </li>
                  );
                })}
                <li>
                  {loaded ? (
                    <FriendRequestSidebarOption />
                  ) : (
                    <Skeleton
                      height={36}
                      width={200}
                      containerClassName="flex-1"
                    />
                  )}
                </li>
              </ul>
            </li>
            <li className="-mx-6 mt-auto flex flex-1 items-center gap-x-4 px-6 py-3 text-sm font-semibold leading-6 text-gray-900">
              <UserProfileSection user={user} />
            </li>
          </ul>
        </nav>
      </div>
      <DeviceSetupCheck user={user}>
        <aside className="max-h-screen container py-16 md:py-12 w-full">
          {children}
        </aside>
      </DeviceSetupCheck>
    </div>
  );
}

function ChatListSkeleton() {
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold leading-6 text-gray-400">Chats</div>
      <div className="flex items-center gap-x-3 p-2">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={20} width={120} />
      </div>
      <div className="flex items-center gap-x-3 p-2">
        <Skeleton circle height={32} width={32} />
        <Skeleton height={20} width={150} />
      </div>
    </div>
  );
}
