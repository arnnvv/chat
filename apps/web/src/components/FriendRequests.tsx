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
        <p className="text-sm italic text-zinc-500">No friend requests..</p>
      ) : (
        friendReqs.map((friendReq) => (
          <div key={friendReq.id} className="flex gap-4 items-center">
            <UserPlus className="text-black" />
            <p className="font-medium text-lg">
              {friendReq.username || friendReq.email}
            </p>
            <button
              type="button"
              onClick={() => handleAccept(friendReq.id)}
              aria-label="accept friend"
              className="w-8 h-8 bg-cyan-500 hover:bg-cyan-600 grid place-items-center rounded-full transition hover:shadow-md"
            >
              <Check className="font-semibold text-white w-3/4 h-3/4" />
            </button>
            <button
              type="button"
              onClick={() => handleReject(friendReq.id)}
              aria-label="deny friend"
              className="w-8 h-8 bg-red-600 hover:bg-red-700 grid place-items-center rounded-full transition hover:shadow-md"
            >
              <X className="font-semibold text-white w-3/4 h-3/4" />
            </button>
          </div>
        ))
      )}
    </>
  );
};
