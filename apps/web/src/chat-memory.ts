import {
  decryptConversationMessages,
  type DecryptOutcome,
  readCachedConversationMessages,
} from "@chat/core/engine";
import type { Message } from "@chat/core/types";

type Resolved = Extract<DecryptOutcome, { ok: true }>;

export interface ShownMessage {
  key: string;
  message: Message | null;
  mine: boolean;
  text: string | null;
  time: number;
  failed: boolean;
}

interface History {
  items: ShownMessage[];
  hasMore: boolean;
}

// Count UTF-16 storage conservatively, including a fixed allowance for row metadata.
const CACHE_BYTES = 4 * 1024 * 1024;

function messageBytes(message: Message | null, text: string | null) {
  return (
    256 +
    2 *
      ((message?.content.length ?? 0) +
        (message?.clientMessageId?.length ?? 0) +
        (message?.createdAt.length ?? 0) +
        (text?.length ?? 0))
  );
}

function boundedCache<K, V>(limit: number) {
  const entries = new Map<K, { value: V; bytes: number }>();
  let totalBytes = 0;

  return {
    get: (key: K) => entries.get(key)?.value,
    set(key: K, value: V, bytes: number) {
      totalBytes -= entries.get(key)?.bytes ?? 0;
      entries.delete(key);
      if (bytes > CACHE_BYTES) return;
      while (entries.size >= limit || totalBytes + bytes > CACHE_BYTES) {
        const oldest = entries.entries().next();
        if (oldest.done) break;
        totalBytes -= oldest.value[1].bytes;
        entries.delete(oldest.value[0]);
      }
      entries.set(key, { value, bytes });
      totalBytes += bytes;
    },
  };
}

/** One dashboard lifetime. In-flight work retains only its own account's memory. */
export function createChatMemory() {
  const resolved = boundedCache<number, { message: Message; outcome: Resolved }>(1000);
  const histories = boundedCache<number, History>(6);

  const find = (message: Message) => {
    const entry = resolved.get(message.id);
    if (
      entry &&
      entry.message.senderId === message.senderId &&
      entry.message.recipientId === message.recipientId &&
      entry.message.content === message.content
    ) {
      return entry.outcome;
    }
    return undefined;
  };

  const save = (message: Message, outcome: DecryptOutcome | undefined) => {
    if (outcome?.ok) {
      resolved.set(
        message.id,
        { message: { ...message }, outcome },
        messageBytes(message, outcome.plaintext),
      );
    }
  };

  return {
    save,
    async readCached(messages: Message[], currentUserId: number, contactId: number) {
      const outcomes = await readCachedConversationMessages(
        messages.map((message) => ({ message, currentUserId, contactId })),
      );
      messages.forEach((message, index) => save(message, outcomes[index]));
      return outcomes;
    },
    async resolve(messages: Message[], currentUserId: number, contactId: number) {
      const outcomes: (DecryptOutcome | undefined)[] = messages.map((message) => {
        const belongs =
          (message.senderId === currentUserId && message.recipientId === contactId) ||
          (message.senderId === contactId && message.recipientId === currentUserId);
        return belongs ? find(message) : undefined;
      });
      const missing = messages.flatMap((message, index) =>
        outcomes[index] ? [] : [{ message, index }],
      );
      if (!missing.length) return outcomes;
      const decrypted = await decryptConversationMessages(
        missing.map(({ message }) => ({ message, currentUserId, contactId })),
      );
      missing.forEach(({ message, index }, offset) => {
        const outcome = decrypted[offset];
        save(message, outcome);
        outcomes[index] = outcome;
      });
      return outcomes;
    },
    history: (contactId: number) => histories.get(contactId),
    saveHistory(contactId: number, history: History) {
      let start = history.items.length;
      let bytes = 0;
      while (start > Math.max(0, history.items.length - 500)) {
        const row = history.items[start - 1];
        const size = messageBytes(row.message, row.text);
        if (bytes + size > CACHE_BYTES) break;
        bytes += size;
        start -= 1;
      }
      // Only retain a contiguous newest suffix, so pagination can recover older rows.
      histories.set(
        contactId,
        {
          items: history.items.slice(start),
          hasMore: history.hasMore || start > 0,
        },
        start === history.items.length ? CACHE_BYTES + 1 : bytes,
      );
    },
  };
}
