"use client";

import { User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type JSX, useEffect, useState } from "react";
import { toast } from "sonner";
import { pusherClient } from "@/lib/pusher-client";
import { toPusherKey } from "@/lib/utils";
import { CustomToast } from "./CustomToast";

interface FriendRequestPayload {
  senderId: number;
  senderName: string;
  senderEmail: string;
  senderImage: string | null;
}

export const FriendRequestSidebarOption = ({
  sessionId,
  initialUnseenFriendRequests,
}: {
  sessionId: number;
  initialUnseenFriendRequests: number;
}) => {
  const [unsceenReq, setUnsceenReq] = useState<number>(
    initialUnseenFriendRequests,
  );
  const pathname = usePathname();

  useEffect(() => {
    const channelName = toPusherKey(`private-user:${sessionId}`);
    pusherClient.subscribe(channelName);

    const friendReqHandler = (payload: FriendRequestPayload) => {
      setUnsceenReq((prev: number) => prev + 1);

      if (pathname !== "/dashboard/requests") {
        toast.custom((t: any) => (
          <CustomToast
            t={t}
            href="/dashboard/requests"
            senderName={payload.senderName}
            senderMessage="Sent you a friend request"
            image={payload.senderImage}
          />
        ));
      }
    };

    const addedFriendHandler = () => {
      setUnsceenReq((prev: number) => prev - 1);
    };

    pusherClient.bind("incoming_friend_request", friendReqHandler);
    pusherClient.bind("new_friend", addedFriendHandler);

    return () => {
      pusherClient.unsubscribe(channelName);
      pusherClient.unbind("incoming_friend_request", friendReqHandler);
      pusherClient.unbind("new_friend", addedFriendHandler);
    };
  }, [sessionId, pathname]);

  return (
    <Link href="/dashboard/requests" className="sidebar-requests">
      <div className="sidebar-requests-icon">
        <User className="icon-4" />
      </div>
      <p className="truncate">Friend requests</p>

      {unsceenReq > 0 ? (
        <div className="sidebar-requests-count">{unsceenReq}</div>
      ) : null}
    </Link>
  );
};
