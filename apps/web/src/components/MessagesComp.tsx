import { describeDecryptionFailure } from "@chat/core/engine";
import { type OutboxRecord, sessionStore } from "@chat/core/session-store";
import type { Friend, Message, SafeUser } from "@chat/core/types";
import type { JSX } from "@solidjs/web";
import type { VirtualItem } from "@tanstack/virtual-core";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { toast } from "solid-sonner";

import { api } from "@/api";
import { chat, chatMemory, onDelivery } from "@/chat";
import type { ShownMessage as Shown } from "@/chat-memory";
import { Avatar } from "@/components/ui/avatar";
import { Check, Loader2 } from "@/components/ui/icons";
import { initial } from "@/lib/utils";
import { createVirtualizer } from "@/lib/virtualizer";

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
        <Show when={!props.follows} fallback={<span class="size-7 shrink-0" />}>
          <Avatar
            class="size-7 text-xs"
            src={(props.row.mine ? props.sessionUser.picture : props.friend.picture) || ""}
          >
            {initial(props.row.mine ? props.sessionUser : props.friend)}
          </Avatar>
        </Show>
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

/** Both inputs are chronological; overlapping deliveries replace only changed rows. */
function merge(current: Shown[], next: Shown[], keys: Set<string>) {
  let result = current;
  const first = next[0]?.message?.id ?? 0;
  const last = next.at(-1)?.message?.id ?? 0;
  if (first > (current.at(-1)?.message?.id ?? 0)) {
    for (const item of next) keys.add(item.key);
    return [...current, ...next];
  }
  if (last < (current[0]?.message?.id ?? 0)) {
    for (const item of next) keys.add(item.key);
    return [...next, ...current];
  }
  for (const item of next) {
    const id = item.message?.id ?? 0;
    let low = 0;
    let high = result.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((result[mid].message?.id ?? 0) < id) low = mid + 1;
      else high = mid;
    }
    const previous = result[low];
    if (previous?.message?.id === id) {
      if (
        item.text === null ||
        (item.failed &&
          !previous.failed &&
          previous.text !== null &&
          previous.message.content === item.message?.content)
      )
        continue;
      if (
        previous.message.content !== item.message?.content ||
        previous.key !== item.key ||
        previous.mine !== item.mine ||
        previous.text !== item.text ||
        previous.failed !== item.failed ||
        previous.time !== item.time
      ) {
        if (result === current) result = current.slice();
        keys.delete(previous.key);
        keys.add(item.key);
        result[low] = item;
      }
    } else {
      if (result === current) result = current.slice();
      keys.add(item.key);
      result.splice(low, 0, item);
    }
  }
  return result;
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
  const memory = chatMemory;
  const conversationId = props.friend.id;
  const cached = memory.history(conversationId);
  let active = true;
  let restoreScroll = cached?.scrollTop ?? null;
  const [items, setItems] = createSignal<Shown[]>(cached?.items ?? []);
  const [pending, setPending] = createSignal<OutboxRecord[]>([]);
  const [hasMore, setHasMore] = createSignal(cached?.hasMore ?? false);
  const [isLoadingMore, setIsLoadingMore] = createSignal(false);
  /** What `items` is about to be: a signal reads as it was until it is flushed. */
  let loaded: Shown[] = cached?.items ?? [];
  const sentKeys = new Set(loaded.map((item) => item.key));
  let more = cached?.hasMore ?? false;
  let atBottom = restoreScroll === null;
  let scrollTop = restoreScroll ?? 0;
  let pageLoaded = false;
  let isFetching = false;
  /** Distance from the end, while older messages are added above. */
  let anchor: number | null = null;

  // One batch: stored text is read in one go, and anything new is saved together.
  const decrypt = async (messages: Message[], currentUserId: number, contactId: number) => {
    const outcomes = await memory
      .resolve(messages, currentUserId, contactId)
      .catch((error: unknown) => messages.map(() => ({ ok: false as const, error })));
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
    if (!active || memory !== chatMemory || !next.length) return;
    loaded = merge(loaded, next, sentKeys);
    setItems(loaded);
  };

  let pendingRead = 0;
  const showPending = async (contactId: number) => {
    const read = ++pendingRead;
    const outbox = await sessionStore.listOutbox().catch(() => null);
    if (active && outbox && read === pendingRead) {
      setPending(outbox.filter(({ input }) => input.receiverId === contactId));
    }
  };

  const ids = createMemo(() => ({ contactId: props.friend.id, userId: props.sessionUser.id }), {
    equals: (a, b) => a.contactId === b.contactId && a.userId === b.userId,
  });

  onSettled(() => () => {
    active = false;
    if (memory === chatMemory && pageLoaded && loaded.length) {
      memory.saveHistory(conversationId, {
        items: loaded,
        hasMore: more,
        scrollTop: atBottom ? null : scrollTop,
      });
    }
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
        if (!messages.length) await showPending(contactId);
      })();
    }),
  );

  // Fetch ciphertext in parallel with sync. New ratchet work waits for the first sync.
  let pageRequest: ReturnType<typeof api.messages> | undefined;
  const fetchLatest = () => {
    pageRequest = api.messages(conversationId);
    void pageRequest.catch(() => undefined);
    return pageRequest;
  };
  onSettled(() => {
    if (!pageRequest) void fetchLatest();
    void showPending(conversationId);
    if (!cached && chat.revision === 0) {
      void pageRequest
        ?.then(async ({ messages }) => {
          const outcomes = await memory.readCached(messages, props.sessionUser.id, conversationId);
          if (!active || pageLoaded || !outcomes.some((outcome) => outcome?.ok)) return;
          commit(
            messages.map((message, index) => ({
              key: keyOf(message),
              message,
              mine: message.senderId === props.sessionUser.id,
              text: outcomes[index]?.plaintext ?? null,
              time: outcomes[index]?.sentAt ?? Date.parse(message.createdAt),
              failed: false,
            })),
          );
        })
        .catch(() => undefined);
    }
  });
  createEffect(
    () => chat.revision,
    (revision) => {
      if (revision === 0 || isLoaded) return;
      isLoaded = true;
      void (async () => {
        try {
          const page = await (pageRequest ?? fetchLatest());
          if (!active) return;
          const shown = await decrypt(page.messages, props.sessionUser.id, conversationId);
          if (!active) return;
          // A cached conversation can have a gap if over a page arrived while away.
          const lastCached = cached?.items.at(-1)?.message?.id;
          const first = page.messages[0]?.id;
          const gap =
            lastCached !== undefined && first !== undefined && first > lastCached && page.hasMore;
          if (gap) {
            loaded = loaded.filter((row) => (row.message?.id ?? 0) >= first);
            sentKeys.clear();
            for (const row of loaded) sentKeys.add(row.key);
            restoreScroll = null;
            atBottom = true;
          }
          commit(shown);
          pageLoaded = true;
          if (!cached || gap) more = page.hasMore;
          setHasMore(more);
        } catch {
          isLoaded = false;
          pageRequest = undefined;
        }
      })();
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
    if (isFetching || !pageLoaded || chat.revision === 0 || !hasMore() || !oldest) {
      return;
    }
    const contactId = props.friend.id;
    const userId = props.sessionUser.id;
    isFetching = true;
    setIsLoadingMore(true);
    try {
      const page = await api.messages(contactId, oldest);
      const shown = await decrypt(page.messages, userId, contactId);
      if (!active || memory !== chatMemory) return;
      anchor = scroller.scrollHeight - scroller.scrollTop;
      commit(shown);
      more = page.hasMore;
      setHasMore(more);
    } catch {
      toast.error("Failed to load older messages.");
    } finally {
      isFetching = false;
      setIsLoadingMore(false);
    }
  };

  const optimisticMessages = createMemo(
    () => chat.pending.filter(({ contactId }) => contactId === conversationId),
    {
      equals: (previous, next) =>
        previous.length === next.length && previous.every((item, i) => item.id === next[i].id),
    },
  );
  const rows = createMemo(() => {
    const current = items();
    const optimistic = optimisticMessages();
    if (!optimistic.length && !pending().length) return current;
    const optimisticIds = new Set(optimistic.map(({ id }) => id));
    return [
      ...current,
      ...pending()
        .filter(({ id }) => !sentKeys.has(id) && !optimisticIds.has(id))
        .map(fromOutbox),
      ...optimistic
        .filter(({ id }) => !sentKeys.has(id))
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
    if (restoreScroll !== null && totalSize() > 0) {
      scroller.scrollTop = restoreScroll;
      restoreScroll = null;
    } else if (anchor !== null) {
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
        scrollTop = scroller.scrollTop;
        atBottom = scroller.scrollHeight - scrollTop - scroller.clientHeight < 40;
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
