import { type JSX, Suspense } from "react";
import {
  RecentChats,
  RecentChatsSkeleton,
} from "@/components/dashboard/RecentChats";

export default function Page() {
  return (
    <div className="container recent-chats">
      <h1 className="page-title">Recent chats</h1>
      <Suspense fallback={<RecentChatsSkeleton />}>
        <RecentChats />
      </Suspense>
    </div>
  );
}
