import { decryptConversationMessages, describeDecryptionFailure } from "@chat/core/engine";
import { type OutboxRecord, sessionStore } from "@chat/core/session-store";
import type { Friend, Message, SafeUser } from "@chat/core/types";
import type { JSX } from "@solidjs/web";
import type { VirtualItem } from "@tanstack/virtual-core";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { toast } from "solid-sonner";

import { api } from "@/api";
import { chat, chatGeneration, onDelivery } from "@/chat";
import { Avatar } from "@/components/ui/avatar";
import { Check, Loader2 } from "@/components/ui/icons";
import { initial } from "@/lib/utils";
import { createVirtualizer } from "@/lib/virtualizer";

interface Shown {
  key: string;
  message: Message | null;
  mine: boolean;
  /** null until it has been decrypted. */
  text: string | null;
  time: number;
  failed: boolean;
}

function formatTime(time: number) {
  const date = new Date(time);
  return [date.getHours(), date.getMinutes()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

function ChatMessage(props: {
  row: Shown;
  /** Whether the one before it is from the same person. */
  follows: boolean;
  friend: Friend;
  sessionUser: SafeUser;
}) {
  return (
    <div class={["chat-message", props.follows ? "pt-0.5" : "pt-3"]}>
      <div class={["flex items-end gap-2", { "flex-row-reverse": props.row.mine }]}>
        <Avatar
          class={props.follows ? "invisible h-7 w-7 text-xs" : "h-7 w-7 text-xs"}
          src={(props.row.mine ? props.sessionUser.picture : props.friend.picture) || ""}
        >
          {initial(props.row.mine ? props.sessionUser : props.friend)}
        </Avatar>
        <div
          class={[
            "max-w-[min(36rem,80%)] min-w-0 rounded-lg px-3 py-1.5 text-message wrap-break-word",
            props.row.mine ? "bg-mine" : "bg-muted",
            {
              "rounded-br-sm": props.row.mine && !props.follows,
              "rounded-bl-sm": !props.row.mine && !props.follows,
            },
          ]}
        >
          {props.row.text ?? "..."}{" "}
          <span class="ml-1.5 inline-flex items-center gap-0.5 align-baseline text-[0.6875rem] whitespace-nowrap text-muted-foreground tabular-nums">
            {formatTime(props.row.time)}
            <Show when={props.row.mine}>
              <span
                class={[
                  "ml-0.5 inline-flex",
                  props.row.message ? "text-highlight" : "text-muted-foreground",
                ]}
                title={props.row.message ? "Sent" : "Pending"}
              >
                <span class="sr-only">{props.row.message ? "Sent" : "Pending"}</span>
                <Check class="h-3.5 w-3.5" aria-hidden="true" />
                <Show when={props.row.message}>
                  <Check class="-ml-2 h-3.5 w-3.5" aria-hidden="true" />
                </Show>
              </span>
            </Show>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Keyed by what stays the same while a message goes from sending to sent. */
const keyOf = (message: Message) => message.clientMessageId ?? String(message.id);

function merge(current: Shown[], next: Shown[]) {
  const byId = new Map(current.map((item) => [item.message?.id, item]));
  for (const item of next) {
    if (item.failed || item.text === null) {
      const previous = byId.get(item.message?.id);
      if (
        previous?.message &&
        item.message &&
        (item.text === null || (!previous.failed && previous.text !== null)) &&
        previous.message.senderId === item.message.senderId &&
        previous.message.recipientId === item.message.recipientId &&
        previous.message.clientMessageId === item.message.clientMessageId &&
        previous.message.content === item.message.content
      )
        continue;
    }
    byId.set(item.message?.id, item);
  }
  return [...byId.values()].sort((a, b) => (a.message?.id ?? 0) - (b.message?.id ?? 0));
}

const fromOutbox = (record: OutboxRecord) => ({
  key: record.id,
  message: null,
  mine: true,
  text: record.plaintext,
  time: record.createdAt,
  failed: false,
});

function VirtualRow(props: {
  item: VirtualItem;
  measure: (element: HTMLElement | null) => void;
  children: JSX.Element;
}) {
  let element!: HTMLDivElement;
  // Once it is in the document, which a ref is too early for.
  onSettled(() => {
    props.measure(element);
    return () => queueMicrotask(() => props.measure(null));
  });
  return (
    <div
      ref={element}
      data-index={props.item.index}
      class="absolute top-0 left-0 w-full"
      style={{ transform: `translateY(${props.item.start}px)` }}
    >
      {props.children}
    </div>
  );
}

export const MessagesComp = (props: { friend: Friend; sessionUser: SafeUser }) => {
  let scroller!: HTMLDivElement;
  const generation = chatGeneration;
  let active = true;
  const isCurrent = () => active && generation === chatGeneration;
  const [items, setItems] = createSignal<Shown[]>([]);
  const [pending, setPending] = createSignal<OutboxRecord[]>([]);
  const [hasMore, setHasMore] = createSignal(false);
  const [isLoadingMore, setIsLoadingMore] = createSignal(false);
  /** What `items` is about to be: a signal reads as it was until it is flushed. */
  let loaded: Shown[] = [];
  let atBottom = true;
  let isFetching = false;
  /** Distance from the end, while older messages are added above. */
  let anchor: number | null = null;

  // One batch: stored text is read in one go, and anything new is saved together.
  const decrypt = async (messages: Message[], currentUserId: number, contactId: number) => {
    const outcomes = await decryptConversationMessages(
      messages.map((message) => ({ message, currentUserId, contactId })),
    ).catch((error: unknown) => messages.map(() => ({ ok: false as const, error })));
    return messages.map((message, index) => {
      const base = { key: keyOf(message), message, mine: message.senderId === currentUserId };
      const outcome = outcomes[index];
      return outcome?.ok
        ? {
            ...base,
            text: outcome.plaintext,
            time: outcome.sentAt ?? Date.parse(message.createdAt),
            failed: false,
          }
        : {
            ...base,
            text: describeDecryptionFailure(outcome?.error),
            time: Date.parse(message.createdAt),
            failed: true,
          };
    });
  };

  const commit = (next: Shown[]) => {
    if (!isCurrent() || !next.length) return;
    loaded = merge(loaded, next);
    setItems(loaded);
  };

  let pendingRead = 0;
  const showPending = async (contactId: number) => {
    if (!isCurrent()) return;
    const read = ++pendingRead;
    const outbox = await sessionStore.listOutbox().catch(() => null);
    if (isCurrent() && outbox && read === pendingRead) {
      setPending(outbox.filter(({ input }) => input.receiverId === contactId));
    }
  };

  const ids = createMemo(() => ({ contactId: props.friend.id, userId: props.sessionUser.id }), {
    equals: (a, b) => a.contactId === b.contactId && a.userId === b.userId,
  });
  onSettled(() => () => {
    active = false;
  });

  // From here on, whatever arrives or is sent is shown without fetching it.
  let isLoaded = false;
  createEffect(ids, ({ contactId, userId }) =>
    onDelivery((messages, sent) => {
      if (!isCurrent()) return;
      const theirs = messages.filter(
        ({ senderId, recipientId }) => senderId === contactId || recipientId === contactId,
      );
      const message = theirs[0];
      if (sent && message) {
        commit([{ ...fromOutbox(sent), message }]);
        return;
      }
      void (async () => {
        if (theirs.length > 0) {
          commit(await decrypt(theirs, userId, contactId));
        }
        await showPending(contactId);
      })();
    }),
  );

  // The newest page, once: the first sync decrypts everything in order.
  createEffect(
    () => ({ ...ids(), revision: chat.revision }),
    ({ contactId, userId, revision }) => {
      if (revision === 0 || isLoaded) {
        return undefined;
      }
      isLoaded = true;
      const load = async () => {
        try {
          const page = await api.messages(contactId);
          if (!isCurrent()) return;
          const shown = await decrypt(page.messages, userId, contactId);
          if (!isCurrent()) return;
          commit(shown);
          setHasMore(page.hasMore);
        } catch {
          // Tried again with the next change.
          isLoaded = false;
        }
        if (isCurrent()) {
          await showPending(contactId);
        }
      };
      void load();
      return undefined;
    },
  );

  // Who is trusted may have changed, so what failed is tried again.
  createEffect(
    () => ({ ...ids(), retries: chat.retries }),
    ({ contactId, userId }) => {
      const failed = loaded.flatMap((item) => (item.failed && item.message ? [item.message] : []));
      if (failed.length > 0) {
        void decrypt(failed, userId, contactId).then(commit);
      }
    },
    { defer: true },
  );

  const fetchPrevious = async () => {
    const oldest = loaded[0]?.message?.id;
    if (!isCurrent() || isFetching || !hasMore() || !oldest) {
      return;
    }
    const contactId = props.friend.id;
    const userId = props.sessionUser.id;
    isFetching = true;
    setIsLoadingMore(true);
    try {
      const page = await api.messages(contactId, oldest);
      if (!isCurrent()) return;
      const shown = await decrypt(page.messages, userId, contactId);
      if (!isCurrent()) return;
      anchor = scroller.scrollHeight - scroller.scrollTop;
      commit(shown);
      setHasMore(page.hasMore);
    } catch {
      if (isCurrent()) toast.error("Failed to load older messages.");
    } finally {
      isFetching = false;
      setIsLoadingMore(false);
    }
  };

  const rows = createMemo(() => {
    const sent = new Set(items().map((item) => item.key));
    const optimistic = chat.pending.filter(({ contactId }) => contactId === props.friend.id);
    const optimisticIds = new Set(optimistic.map(({ id }) => id));
    return [
      ...items(),
      ...pending()
        .filter(({ id }) => !sent.has(id) && !optimisticIds.has(id))
        .map(fromOutbox),
      ...optimistic
        .filter(({ id }) => !sent.has(id))
        .map(({ id, text, time }) => ({
          key: id,
          message: null,
          mine: true,
          text,
          time,
          failed: false,
        })),
    ];
  });

  const { virtual, measure } = createVirtualizer(() => {
    const current = rows();
    return {
      count: current.length,
      getScrollElement: () => scroller,
      estimateSize: () => 48,
      overscan: 10,
      getItemKey: (index) => current[index].key,
    };
  });

  // Also runs as rows are measured, which changes the total height.
  const totalSize = createMemo(() => virtual().totalSize);
  createEffect(totalSize, () => {
    if (anchor !== null) {
      scroller.scrollTop = scroller.scrollHeight - anchor;
      anchor = null;
    } else if (atBottom) {
      scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
    }
  });

  return (
    <div
      ref={scroller}
      id="messages"
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-3 [overflow-anchor:none] md:px-6"
      onScroll={() => {
        atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
        if (scroller.scrollTop < 200) {
          void fetchPrevious();
        }
      }}
    >
      <div class="relative w-full" style={{ height: `${totalSize()}px` }}>
        <Show when={isLoadingMore() && hasMore()}>
          <div class="absolute inset-x-0 top-0 my-4 flex justify-center">
            <Loader2 class="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        </Show>
        <For each={virtual().items} keyed={(item) => item.key}>
          {(item) => (
            <Show when={rows()[item().index]}>
              {(row) => (
                <VirtualRow item={item()} measure={measure}>
                  <ChatMessage
                    row={row()}
                    follows={rows()[item().index - 1]?.mine === row().mine}
                    friend={props.friend}
                    sessionUser={props.sessionUser}
                  />
                </VirtualRow>
              )}
            </Show>
          )}
        </For>
      </div>
    </div>
  );
};
