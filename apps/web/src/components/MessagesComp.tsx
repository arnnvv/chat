import { decryptConversationMessage, describeDecryptionFailure } from "@chat/core/engine";
import { type OutboxRecord, sessionStore } from "@chat/core/session-store";
import type { Friend, Message, SafeUser } from "@chat/core/types";
import type { JSX } from "@solidjs/web";
import type { VirtualItem } from "@tanstack/virtual-core";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { toast } from "solid-sonner";

import { api } from "@/api";
import { chat, onDelivery } from "@/chat";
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

/** Rests with the last row, not the padding under it, at the edge. */
const BOTTOM_PADDING = 24;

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
    <div class="chat-message">
      <div class={["flex items-end space-x-2", { "justify-end space-x-reverse": props.row.mine }]}>
        <div
          class={["shrink-0", props.row.mine ? "order-2" : "order-1", { invisible: props.follows }]}
        >
          <Avatar
            class="h-8 w-8"
            src={(props.row.mine ? props.sessionUser.picture : props.friend.picture) || ""}
          >
            {initial(props.friend)}
          </Avatar>
        </div>
        <div
          class={[
            "flex max-w-md flex-col space-y-2 text-base",
            props.row.mine ? "order-1" : "order-2",
          ]}
        >
          <span
            class={[
              "inline-block rounded-lg px-4 py-2 wrap-break-word",
              props.row.mine ? "bg-cyan-500 text-white" : "bg-gray-200 text-gray-900",
              {
                "rounded-br-none": props.row.mine && !props.follows,
                "rounded-bl-none": !props.row.mine && !props.follows,
              },
            ]}
          >
            {props.row.text ?? "..."}{" "}
            <span class="ml-2 text-xs text-gray-400">{formatTime(props.row.time)}</span>
            <Show when={props.row.mine}>
              <span
                class="ml-1 inline-flex align-middle text-white"
                role="img"
                aria-label={props.row.message ? "Sent" : "Pending"}
                title={props.row.message ? "Sent" : "Pending"}
              >
                <Check class="h-4 w-4" />
                <Show when={props.row.message}>
                  <Check class="-ml-2 h-4 w-4" />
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
      class="absolute top-0 left-0 min-h-18.75 w-full"
      style={{ transform: `translateY(${props.item.start}px)` }}
    >
      {props.children}
    </div>
  );
}

export const MessagesComp = (props: { friend: Friend; sessionUser: SafeUser }) => {
  let scroller!: HTMLDivElement;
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

  const decrypt = (messages: Message[], currentUserId: number, contactId: number) =>
    Promise.all(
      messages.map(async (message) => {
        const base = { key: keyOf(message), message, mine: message.senderId === currentUserId };
        try {
          const opened = await decryptConversationMessage({ message, currentUserId, contactId });
          return {
            ...base,
            text: opened.plaintext,
            time: opened.sentAt ?? Date.parse(message.createdAt),
            failed: false,
          };
        } catch (error) {
          return {
            ...base,
            text: describeDecryptionFailure(error),
            time: Date.parse(message.createdAt),
            failed: true,
          };
        }
      }),
    );

  const commit = (next: Shown[]) => {
    loaded = merge(loaded, next);
    setItems(loaded);
  };

  let pendingRead = 0;
  const showPending = async (contactId: number) => {
    const read = ++pendingRead;
    const outbox = await sessionStore.listOutbox().catch(() => null);
    if (outbox && read === pendingRead) {
      setPending(outbox.filter(({ input }) => input.receiverId === contactId));
    }
  };

  const ids = createMemo(() => ({ contactId: props.friend.id, userId: props.sessionUser.id }), {
    equals: (a, b) => a.contactId === b.contactId && a.userId === b.userId,
  });

  // From here on, whatever arrives or is sent is shown without fetching it.
  let isLoaded = false;
  createEffect(ids, ({ contactId, userId }) =>
    onDelivery((messages, sent) => {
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
      let cancelled = false;
      isLoaded = true;
      const load = async () => {
        try {
          const page = await api.messages(contactId);
          const shown = await decrypt(page.messages, userId, contactId);
          commit(shown);
          setHasMore(page.hasMore);
        } catch {
          // Tried again with the next change.
          isLoaded = false;
        }
        if (!cancelled) {
          await showPending(contactId);
        }
      };
      void load();
      return () => {
        cancelled = true;
      };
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
    if (isFetching || !hasMore() || !oldest) {
      return;
    }
    const contactId = props.friend.id;
    const userId = props.sessionUser.id;
    isFetching = true;
    setIsLoadingMore(true);
    try {
      const page = await api.messages(contactId, oldest);
      const shown = await decrypt(page.messages, userId, contactId);
      anchor = scroller.scrollHeight - scroller.scrollTop;
      commit(shown);
      setHasMore(page.hasMore);
    } catch {
      toast.error("Failed to load older messages.");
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
      estimateSize: () => 75,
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
      scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - BOTTOM_PADDING;
    }
  });

  return (
    <div
      ref={scroller}
      id="messages"
      class="scrollbar-thumb-blue scrollbar-thumb-rounded scrollbar-track-blue-lighter scrollbar-w-2 scrolling-touch flex h-full flex-1 flex-col gap-4 overflow-y-auto p-3 [overflow-anchor:none]"
      onScroll={() => {
        atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
        if (scroller.scrollTop < 200) {
          void fetchPrevious();
        }
      }}
    >
      <div class="relative w-full shrink-0" style={{ height: `${totalSize()}px` }}>
        <Show when={isLoadingMore() && hasMore()}>
          <div class="absolute inset-x-0 top-0 my-4 flex justify-center">
            <Loader2 class="h-6 w-6 animate-spin" />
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
