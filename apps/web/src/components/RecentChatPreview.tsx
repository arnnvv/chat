import type { Friend } from "@chat/core/types";
import { createEffect, createMemo, createSignal, Match, Switch, useContext } from "solid-js";

import { chat, chatMemory } from "@/chat";
import { Lock } from "@/components/ui/icons";
import { MemberContext } from "@/session";

export const RecentChatPreview = (props: { friend: Friend }) => {
  const member = useContext(MemberContext);
  // undefined until it has been tried, null when it can't be read.
  const [preview, setPreview] = createSignal<string | null | undefined>(undefined);

  const lastMessage = createMemo(
    () => {
      const message = props.friend.lastMessage;
      return message && { ...message };
    },
    {
      equals: (a, b) =>
        a?.id === b?.id &&
        a?.content === b?.content &&
        a?.senderId === b?.senderId &&
        a?.recipientId === b?.recipientId,
    },
  );

  let attempted:
    | {
        message: NonNullable<ReturnType<typeof lastMessage>>;
        contactId: number;
        currentUserId: number;
        memory: typeof chatMemory;
      }
    | undefined;
  let failed = true;
  createEffect(
    () => ({
      message: lastMessage(),
      contactId: props.friend.id,
      currentUserId: member().id,
      // Not before the first sync: this must not decrypt out of order.
      revision: chat.revision,
      retries: chat.retries,
    }),
    ({ message, contactId, currentUserId, revision }) => {
      if (!message || revision === 0) return undefined;
      const memory = chatMemory;
      const sameAttempt =
        attempted?.message === message &&
        attempted.contactId === contactId &&
        attempted.currentUserId === currentUserId &&
        attempted.memory === memory;
      if (sameAttempt && !failed) return undefined;
      if (!sameAttempt) setPreview(undefined);
      attempted = { message, contactId, currentUserId, memory };
      failed = true;
      let cancelled = false;
      memory.resolve([message], currentUserId, contactId).then(
        ([outcome]) => {
          if (!cancelled && memory === chatMemory) {
            failed = !outcome?.ok;
            if (outcome?.ok) setPreview(outcome.plaintext);
            else setPreview(null);
          }
        },
        () => {
          if (!cancelled && memory === chatMemory) setPreview(null);
        },
      );
      return () => {
        cancelled = true;
      };
    },
  );

  return (
    <div class="min-w-0 flex-1">
      <h4 class="truncate font-medium">{props.friend.username}</h4>
      <p class="truncate text-sm text-muted-foreground">
        <span class="text-foreground">
          {props.friend.lastMessage?.senderId === member().id ? "You: " : ""}
        </span>
        <Switch fallback={preview()}>
          <Match when={!props.friend.lastMessage}>No messages yet.</Match>
          <Match when={preview() === undefined}>Loading message...</Match>
          <Match when={preview() === null}>
            <span class="inline-flex items-center gap-1 align-bottom italic">
              <Lock class="h-3.5 w-3.5" />
              Encrypted Message
            </span>
          </Match>
        </Switch>
      </p>
    </div>
  );
};
