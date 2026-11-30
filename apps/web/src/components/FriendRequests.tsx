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
    fallback={<p class="text-sm text-zinc-500 italic">No friend requests..</p>}
  >
    {(request) => (
      <div class="flex items-center gap-4">
        <UserPlus class="text-black" />
        <p class="text-lg font-medium">{request().username || request().email}</p>
        <button
          type="button"
          onClick={() => void respond(acceptFriendRequest, request().id)}
          aria-label="accept friend"
          class="grid h-8 w-8 place-items-center rounded-full bg-cyan-500 transition hover:bg-cyan-600 hover:shadow-md"
        >
          <Check class="h-3/4 w-3/4 font-semibold text-white" />
        </button>
        <button
          type="button"
          onClick={() => void respond(rejectFriendRequest, request().id)}
          aria-label="deny friend"
          class="grid h-8 w-8 place-items-center rounded-full bg-red-600 transition hover:bg-red-700 hover:shadow-md"
        >
          <X class="h-3/4 w-3/4 font-semibold text-white" />
        </button>
      </div>
    )}
  </For>
);
