"use client";

import { Check, UserPlus, X } from "lucide-react";
import { type JSX, useEffect, useState } from "react";
import { toast } from "sonner";
import { acceptFriendRequest, rejectFriendRequest } from "@/actions";
import { pusherClient } from "@/lib/pusher-client";
import { toPusherKey } from "@/lib/utils";

interface IncomingFriendRequest {
  id: number;
  username: string;
  email: string;
}

interface PusherPayload {
  senderId: number;
  senderEmail: string;
  senderName: string;
}

export const FriendRequests = ({
  incommingFriendReqs,
  sessionId,
}: {
  incommingFriendReqs: IncomingFriendRequest[];
  sessionId: number;
}) => {
  const [friendReqs, setFriendReqs] =
    useState<IncomingFriendRequest[]>(incommingFriendReqs);

  useEffect(() => {
    const channelName = toPusherKey(`private-user:${sessionId}`);
    pusherClient.subscribe(channelName);

    const friendReqHandler = (payload: PusherPayload) => {
      const { senderId, senderEmail, senderName } = payload;
      setFriendReqs((prevReqs) => [
        ...prevReqs,
        {
          id: senderId,
          email: senderEmail,
          username: senderName,
        },
      ]);
    };

    const eventName = "incoming_friend_request";
    pusherClient.bind(eventName, friendReqHandler);

    return () => {
      pusherClient.unsubscribe(channelName);
      pusherClient.unbind(eventName, friendReqHandler);
    };
  }, [sessionId]);

  const handleAccept = async (senderId: number) => {
    const res = await acceptFriendRequest(senderId);
    if ("error" in res) {
      toast.error(res.error);
    } else {
      toast.success(res.message);
      setFriendReqs((prev) => prev.filter((req) => req.id !== senderId));
    }
  };

  const handleReject = async (senderId: number) => {
    const res = await rejectFriendRequest(senderId);
    if ("error" in res) {
      toast.error(res.error);
    } else {
      toast.success(res.message);
      setFriendReqs((prev) => prev.filter((req) => req.id !== senderId));
    }
  };

  return (
    <>
      {friendReqs.length === 0 ? (
        <p className="requests-empty">No friend requests..</p>
      ) : (
        friendReqs.map((friendReq) => (
          <div key={friendReq.id} className="request">
            <UserPlus className="text-black" />
            <p className="request-email">
              {friendReq.username || friendReq.email}
            </p>
            <button
              type="button"
              onClick={() => handleAccept(friendReq.id)}
              aria-label="accept friend"
              className="request-accept"
            >
              <Check className="request-icon" />
            </button>
            <button
              type="button"
              onClick={() => handleReject(friendReq.id)}
              aria-label="deny friend"
              className="request-reject"
            >
              <X className="request-icon" />
            </button>
          </div>
        ))
      )}
    </>
  );
};
