import {
  decryptConversationMessage,
  describeDecryptionFailure,
} from "@chat/core/engine";
import { type OutboxRecord, sessionStore } from "@chat/core/session-store";
import type { Friend, Message } from "@chat/core/types";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Loader2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { useChat } from "@/chat";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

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

function formatTime({ time }: Shown) {
  const date = new Date(time);
  return [date.getHours(), date.getMinutes()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

function ChatMessage({
  message,
  isCurrentUser,
  hasNxtMessage,
  chatPartner,
  sessionImg,
}: {
  message: Shown;
  isCurrentUser: boolean;
  hasNxtMessage: boolean;
  chatPartner: Friend;
  sessionImg: string | null | undefined;
}) {
  return (
    <div className="chat-message">
      <div
        className={cn(
          "flex items-end space-x-2",
          isCurrentUser && "justify-end space-x-reverse",
        )}
      >
        <div
          className={cn("flex-shrink-0", {
            "order-2": isCurrentUser,
            "order-1": !isCurrentUser,
            invisible: hasNxtMessage,
          })}
        >
          <Avatar className="w-8 h-8">
            <AvatarImage
              src={
                !isCurrentUser ? chatPartner.picture || "" : sessionImg || ""
              }
            />
            <AvatarFallback>
              {chatPartner.username
                ? chatPartner.username[0]
                : chatPartner.email[0]}
            </AvatarFallback>
          </Avatar>
        </div>
        <div
          className={cn(
            "flex flex-col space-y-2 text-base max-w-md",
            isCurrentUser ? "order-1" : "order-2",
          )}
        >
          <span
            className={cn(
              "px-4 py-2 rounded-lg inline-block break-words",
              isCurrentUser
                ? "bg-cyan-500 text-white"
                : "bg-gray-200 text-gray-900",
              isCurrentUser && !hasNxtMessage && "rounded-br-none",
              !isCurrentUser && !hasNxtMessage && "rounded-bl-none",
            )}
          >
            {message.text ?? "..."}{" "}
            <span className="ml-2 text-xs text-gray-400">
              {formatTime(message)}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

function merge(current: Shown[], next: Shown[]) {
  const byId = new Map(current.map((item) => [item.message?.id, item]));
  for (const item of next) {
    byId.set(item.message?.id, item);
  }
  return [...byId.values()].sort(
    (a, b) => (a.message?.id ?? 0) - (b.message?.id ?? 0),
  );
}

/** Keyed by what stays the same while a message goes from sending to sent. */
const keyOf = (message: Message) =>
  message.clientMessageId ?? String(message.id);

export const MessagesComp = ({
  chatPartner,
  sessionImg,
  sessionId,
  trustVersion,
}: {
  trustVersion: number;
  chatPartner: Friend;
  sessionId: number;
  sessionImg: string | null | undefined;
}) => {
  const { revision } = useChat();
  const parentRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<Shown[]>([]);
  const [pending, setPending] = useState<OutboxRecord[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const loadedRef = useRef<Shown[]>([]);
  const atBottom = useRef(true);
  const isFetching = useRef(false);
  /** Distance from the end, while older messages are added above. */
  const anchor = useRef<number | null>(null);

  const decrypt = useCallback(
    (messages: Message[]) =>
      Promise.all(
        messages.map(async (message): Promise<Shown> => {
          const base = {
            key: keyOf(message),
            message,
            mine: message.senderId === sessionId,
          };
          try {
            const opened = await decryptConversationMessage({
              message,
              currentUserId: sessionId,
              contactId: chatPartner.id,
            });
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
      ),
    [chatPartner.id, sessionId],
  );

  const commit = useCallback((next: Shown[]) => {
    loadedRef.current = merge(loadedRef.current, next);
    setItems(loadedRef.current);
  }, []);

  useEffect(() => {
    void trustVersion;
    // Wait for the first sync, which decrypts everything in order.
    if (revision === 0) {
      return undefined;
    }
    let cancelled = false;

    const load = async () => {
      try {
        const newest = loadedRef.current.at(-1)?.message?.id ?? 0;
        const isFirst = newest === 0;
        let page = await api.messages(chatPartner.id);
        const firstPageHasMore = page.hasMore;
        const fetched = [...page.messages];
        // Catch up without leaving a hole, however long we were away.
        // oxlint-disable-next-line no-unmodified-loop-condition
        while (!isFirst && page.hasMore && page.messages[0].id > newest) {
          page = await api.messages(chatPartner.id, page.messages[0].id);
          fetched.unshift(...page.messages);
        }
        // Failed messages are retried: the devices may be trusted by now.
        const failed = loadedRef.current.flatMap((item) =>
          item.failed && item.message ? [item.message] : [],
        );
        const shown = await decrypt([...failed, ...fetched]);
        const outbox = await sessionStore.listOutbox();
        if (!cancelled) {
          commit(shown);
          setPending(
            outbox.filter(({ input }) => input.receiverId === chatPartner.id),
          );
          if (isFirst) {
            setHasMore(firstPageHasMore);
          }
        }
      } catch {
        const outbox = await sessionStore.listOutbox().catch(() => []);
        if (!cancelled) {
          setPending(
            outbox.filter(({ input }) => input.receiverId === chatPartner.id),
          );
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [chatPartner.id, commit, decrypt, revision, trustVersion]);

  const fetchPrevious = async () => {
    const oldest = loadedRef.current[0]?.message?.id;
    if (isFetching.current || !hasMore || !oldest) {
      return;
    }
    isFetching.current = true;
    setIsLoadingMore(true);
    try {
      const page = await api.messages(chatPartner.id, oldest);
      const shown = await decrypt(page.messages);
      const element = parentRef.current;
      anchor.current = element
        ? element.scrollHeight - element.scrollTop
        : null;
      commit(shown);
      setHasMore(page.hasMore);
    } catch {
      toast.error("Failed to load older messages.");
    } finally {
      isFetching.current = false;
      setIsLoadingMore(false);
    }
  };

  const sentKeys = new Set(items.map((item) => item.key));
  const rows: Shown[] = [
    ...items,
    ...pending
      .filter(({ id }) => !sentKeys.has(id))
      .map((record): Shown => ({
        key: record.id,
        message: null,
        mine: true,
        text: record.plaintext,
        time: record.createdAt,
        failed: false,
      })),
  ];

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 75,
    overscan: 10,
    getItemKey: (index) => rows[index].key,
  });
  const totalSize = virtualizer.getTotalSize();

  // Also runs as rows are measured, which changes the total height.
  useLayoutEffect(() => {
    void rows.length;
    void totalSize;
    const element = parentRef.current;
    if (!element) {
      return;
    }
    if (anchor.current !== null) {
      element.scrollTop = element.scrollHeight - anchor.current;
      anchor.current = null;
    } else if (atBottom.current) {
      element.scrollTop =
        element.scrollHeight - element.clientHeight - BOTTOM_PADDING;
    }
  }, [rows.length, totalSize]);

  return (
    <div
      ref={parentRef}
      id="messages"
      className="flex h-full flex-1 flex-col gap-4 p-3 overflow-y-auto scrollbar-thumb-blue scrollbar-thumb-rounded scrollbar-track-blue-lighter scrollbar-w-2 scrolling-touch [overflow-anchor:none]"
      onScroll={({ currentTarget: element }) => {
        atBottom.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 40;
        if (element.scrollTop < 200) {
          void fetchPrevious();
        }
      }}
    >
      <div
        className="relative w-full shrink-0"
        style={{ height: `${totalSize}px` }}
      >
        {isLoadingMore && hasMore && (
          <div className="absolute inset-x-0 top-0 flex justify-center my-4">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        )}
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const row = rows[virtualRow.index];
          return (
            <div
              key={row.key}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              className={cn(
                "absolute top-0 left-0 w-full min-h-[75px]",
                !row.message && "opacity-60",
              )}
              style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
              <ChatMessage
                message={row}
                isCurrentUser={row.mine}
                hasNxtMessage={rows[virtualRow.index - 1]?.mine === row.mine}
                chatPartner={chatPartner}
                sessionImg={sessionImg}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
