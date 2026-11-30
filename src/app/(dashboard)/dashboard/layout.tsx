import "react-loading-skeleton/dist/skeleton.css";
import type { Metadata } from "next";
import Link from "next/link";
import { type JSX, type ReactNode, Suspense } from "react";
import Skeleton from "react-loading-skeleton";
import { DeviceSetupCheck } from "@/components/DeviceSetupCheck";
import { DynamicFriendRequestOption } from "@/components/dashboard/DynamicFriendRequestOption";
import {
  ChatListSkeleton,
  DynamicSidebarChatList,
} from "@/components/dashboard/DynamicSidebarChatList";
import {
  UserProfileSection,
  UserProfileSkeleton,
} from "@/components/dashboard/UserProfileSection";
import { type Icon, Icons } from "@/components/Icons";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Your dashboard",
};

const sidebarNav: { id: number; name: string; href: string; Icon: Icon }[] = [
  { id: 1, name: "Add friend", href: "/dashboard/add", Icon: "UserPlus" },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="dashboard">
      <div className="sidebar">
        <Link href="/dashboard" className="sidebar-logo">
          <Icons.Logo className="sidebar-logo-image" />
        </Link>

        <nav className="sidebar-nav">
          <ul className="sidebar-sections">
            <li>
              <Suspense fallback={<ChatListSkeleton />}>
                <DynamicSidebarChatList />
              </Suspense>
            </li>
            <li>
              <div className="sidebar-heading">Overview</div>
              <ul className="sidebar-links">
                {sidebarNav.map((opn) => {
                  const Icon = Icons[opn.Icon];
                  return (
                    <li key={opn.id}>
                      <Link href={opn.href} className="sidebar-link">
                        <span className="sidebar-link-icon">
                          <Icon className="icon-4" />
                        </span>
                        <span className="truncate">{opn.name}</span>
                      </Link>
                    </li>
                  );
                })}
                <li>
                  <Suspense
                    fallback={
                      <Skeleton
                        height={36}
                        width={200}
                        containerClassName="sidebar-grow"
                      />
                    }
                  >
                    <DynamicFriendRequestOption />
                  </Suspense>
                </li>
              </ul>
            </li>
            <li className="sidebar-profile">
              <Suspense fallback={<UserProfileSkeleton />}>
                <UserProfileSection />
              </Suspense>
            </li>
          </ul>
        </nav>
      </div>
      <DeviceSetupCheck>
        <aside className="container dashboard-main">{children}</aside>
      </DeviceSetupCheck>
    </div>
  );
}
