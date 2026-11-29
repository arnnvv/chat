import type { ChatDevices } from "@chat/core/types";

/** How long an answer is reused. A change announced over realtime ends it sooner. */
const MAX_AGE_MS = 30_000;

/**
 * Remembers who has which devices, so that a burst of messages asks once. What
 * may be trusted is decided from pinned keys every time, never from here.
 */
export function createDeviceDirectory(load: (contactId: number) => Promise<ChatDevices>) {
  const entries = new Map<number, { at: number; answer: Promise<ChatDevices> }>();

  const ask = (contactId: number) => {
    const entry = { at: Date.now(), answer: load(contactId) };
    entries.set(contactId, entry);
    entry.answer.catch(() => {
      // A failure is nobody else's answer.
      if (entries.get(contactId) === entry) entries.delete(contactId);
    });
    return entry.answer;
  };

  return {
    get(contactId: number) {
      const entry = entries.get(contactId);
      return entry && Date.now() - entry.at < MAX_AGE_MS ? entry.answer : ask(contactId);
    },

    /** Asks again, for decisions that must not rest on an earlier answer. */
    refresh: ask,

    /** Asks again only if the device isn't in what is remembered. */
    async including(contactId: number, deviceId: number) {
      const devices = await this.get(contactId);
      const isKnown = [...devices.own, ...devices.contact].some(({ id }) => id === deviceId);
      return isKnown ? devices : ask(contactId);
    },

    forget(contactId?: number) {
      if (contactId === undefined) entries.clear();
      else entries.delete(contactId);
    },
  };
}
