import { For } from "solid-js";
import { toast } from "solid-sonner";

import { acceptFriendRequest, rejectFriendRequest } from "@/actions";
import { chat } from "@/chat";
import { Check, UserPlus, X } from "@/components/ui/icons";

type Answer = typeof acceptFriendRequest;

async function respond(answer: Answer, senderId: number) {
  const res = await answer(senderId);
  if ("error" in res) {
    toast.error(res.error ?? "Something went wrong.");
  } else {
    toast.success(res.message);
  }
}

export const FriendRequests = () => (
  <For
    each={chat.requests}
    keyed={(request) => request.id}
    fallback={<p class="requests-empty">No friend requests..</p>}
  >
    {(request) => (
      <div class="request">
        <UserPlus class="text-black" />
        <p class="request-email">{request().username || request().email}</p>
        <button
          type="button"
          onClick={() => void respond(acceptFriendRequest, request().id)}
          aria-label="accept friend"
          class="request-accept"
        >
          <Check class="request-icon" />
        </button>
        <button
          type="button"
          onClick={() => void respond(rejectFriendRequest, request().id)}
          aria-label="deny friend"
          class="request-reject"
        >
          <X class="request-icon" />
        </button>
      </div>
    )}
  </For>
);
