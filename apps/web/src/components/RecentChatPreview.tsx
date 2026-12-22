import { decryptConversationMessage } from "@chat/core/engine";
import type { Friend, Message } from "@chat/core/types";
import { createEffect, createSignal, Match, Switch, useContext } from "solid-js";

import { chat, chatGeneration } from "@/chat";
import { Lock } from "@/components/ui/icons";
import { MemberContext } from "@/session";

export const RecentChatPreview = (props: { friend: Friend }) => {
  const member = useContext(MemberContext);
  // undefined until it has been tried, null when it can't be read.
  const [preview, setPreview] = createSignal<string | null | undefined>(undefined);
  let previous: Message | undefined;

  createEffect(
    () => ({
      message: props.friend.lastMessage && { ...props.friend.lastMessage },
      contactId: props.friend.id,
      currentUserId: member().id,
      // Not before the first sync: this must not decrypt out of order.
      revision: chat.revision,
      retries: chat.retries,
    }),
    ({ message, contactId, currentUserId, revision }) => {
      if (!message || revision === 0) return undefined;
      if (
        previous?.id !== message.id ||
        previous.senderId !== message.senderId ||
        previous.recipientId !== message.recipientId ||
        previous.content !== message.content ||
        previous.clientMessageId !== message.clientMessageId
      )
        setPreview(undefined);
      previous = message;
      const generation = chatGeneration;
      let cancelled = false;
      decryptConversationMessage({ message, currentUserId, contactId }).then(
        ({ plaintext }) => {
          if (!cancelled && generation === chatGeneration) setPreview(plaintext);
        },
        () => {
          if (!cancelled && generation === chatGeneration) setPreview(null);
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
