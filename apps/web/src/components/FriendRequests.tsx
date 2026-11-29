import { Check, UserPlus, X } from "lucide-react";
import { toast } from "sonner";

import { acceptFriendRequest, rejectFriendRequest } from "@/actions";
import { useChat } from "@/chat";

export const FriendRequests = () => {
  const { requests: friendReqs } = useChat();

  const handleAccept = async (senderId: number) => {
    const res = await acceptFriendRequest(senderId);
    if ("error" in res) {
      toast.error(res.error);
    } else {
      toast.success(res.message);
    }
  };

  const handleReject = async (senderId: number) => {
    const res = await rejectFriendRequest(senderId);
    if ("error" in res) {
      toast.error(res.error);
    } else {
      toast.success(res.message);
    }
  };

  return (
    <>
      {friendReqs.length === 0 ? (
        <p className="text-sm text-zinc-500 italic">No friend requests..</p>
      ) : (
        friendReqs.map((friendReq) => (
          <div key={friendReq.id} className="flex items-center gap-4">
            <UserPlus className="text-black" />
            <p className="text-lg font-medium">{friendReq.username || friendReq.email}</p>
            <button
              type="button"
              onClick={() => handleAccept(friendReq.id)}
              aria-label="accept friend"
              className="grid h-8 w-8 place-items-center rounded-full bg-cyan-500 transition hover:bg-cyan-600 hover:shadow-md"
            >
              <Check className="h-3/4 w-3/4 font-semibold text-white" />
            </button>
            <button
              type="button"
              onClick={() => handleReject(friendReq.id)}
              aria-label="deny friend"
              className="grid h-8 w-8 place-items-center rounded-full bg-red-600 transition hover:bg-red-700 hover:shadow-md"
            >
              <X className="h-3/4 w-3/4 font-semibold text-white" />
            </button>
          </div>
        ))
      )}
    </>
  );
};
