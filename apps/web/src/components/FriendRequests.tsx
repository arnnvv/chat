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
    fallback={<p class="text-sm text-muted-foreground italic">No friend requests..</p>}
  >
    {(request) => (
      <div class="flex items-center gap-3 rounded-lg border bg-card py-2.5 pr-2.5 pl-4">
        <UserPlus class="h-5 w-5 shrink-0 text-muted-foreground" />
        <p class="min-w-0 flex-1 truncate font-medium">{request().username || request().email}</p>
        <button
          type="button"
          onClick={() => void respond(acceptFriendRequest, request().id)}
          aria-label="accept friend"
          class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/85"
        >
          <Check class="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => void respond(rejectFriendRequest, request().id)}
          aria-label="deny friend"
          class="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-destructive/40 text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    )}
  </For>
);
