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
  scrollTop: number | null;
}

function remember<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
}

/** One dashboard lifetime. In-flight work retains only its own account's memory. */
export function createChatMemory() {
  const resolved = new Map<number, { message: Message; outcome: Resolved }>();
  const histories = new Map<number, History>();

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
    if (outcome?.ok) remember(resolved, message.id, { message: { ...message }, outcome }, 1000);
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
      const truncated = history.items.length > 500;
      remember(
        histories,
        contactId,
        truncated ? { items: history.items.slice(-500), hasMore: true, scrollTop: null } : history,
        6,
      );
    },
  };
}
