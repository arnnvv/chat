import { cryptoStore } from "@chat/core/crypto-store";
import { encodeBase64 } from "@chat/core/encoding";
import {
  configureTransport,
  deviceDirectory,
  flushOutbox,
  maintainDeviceKeys,
  syncMessages,
} from "@chat/core/engine";
import { type OutboxRecord, sessionStore } from "@chat/core/session-store";
import {
  ApiError,
  chatIdFor,
  type Friend,
  type FriendRequestInfo,
  type Message,
  type SafeUser,
} from "@chat/core/types";
import { isRatchetMessagePayload, parseStoredMessagePayload } from "@chat/core/wire-format";
import type { JSX } from "@solidjs/web";
import { createComponent, createStore, reconcile } from "solid-js";
import { toast } from "solid-sonner";

import { API_ORIGIN, api, transport } from "@/api";
import { createChatMemory } from "@/chat-memory";
import { CustomToast } from "@/components/CustomToast";
import { coalesce } from "@/lib/utils";

export interface PendingMessage {
  id: string;
  contactId: number;
  text: string;
  time: number;
}

export interface ChatState {
  pending: PendingMessage[];
  /** Changes whenever new messages may be readable. 0 until the first sync. */
  revision: number;
  /** Changes when messages that couldn't be read are worth another try. */
  retries: number;
  /** Friends and requests become available independently. */
  friendsLoaded: boolean;
  requestsLoaded: boolean;
  friends: Friend[];
  requests: FriendRequestInfo[];
  /** Messages that arrived in chats that weren't open, per contact. */
  unseen: Record<number, number>;
  /** Text the server refused, per contact, waiting to be put back. */
  returned: Record<number, string>;
}

const initial = (): ChatState => ({
  pending: [],
  revision: 0,
  retries: 0,
  friendsLoaded: false,
  requestsLoaded: false,
  friends: [],
  requests: [],
  unseen: {},
  returned: {},
});

const [state, setState] = createStore<ChatState>(initial());

/** What the screens show. Changed only in this file. */
export { state as chat };

let userId = 0;
let ready = false;
export let chatMemory = createChatMemory();
/** Announced over realtime, but not yet fetched. */
const announced = new Set<number>();
/** Sent by this tab, so their echoes say nothing new. */
const sentHere = new Set<string>();
/** How far this tab has got. Other tabs get further on their own. */
let cursor: number | undefined;
/** Whether the next sync should also look a little further back. */
let lookBack = true;
/** Initial or failed synchronizations still need a full attempt, even without an announcement. */
let syncRequired = true;

export function addPending(message: PendingMessage) {
  setState((draft) => {
    draft.pending.push(message);
  });
}

export function removePending(id: string) {
  setState((draft) => {
    draft.pending = draft.pending.filter((message) => message.id !== id);
  });
}

type Delivery = (messages: Message[], sent?: OutboxRecord) => void;
/** Open conversations, which show what arrives without asking for it. */
const deliveries = new Set<Delivery>();

/** `listener` gets every message as it arrives or has been sent. */
export function onDelivery(listener: Delivery) {
  deliveries.add(listener);
  return () => {
    deliveries.delete(listener);
  };
}
const isOpen = (contactId: number) =>
  window.location.pathname.split("/").at(-1)?.split("--").map(Number).includes(contactId) ?? false;

/** Called on navigation. */
export function clearUnseen() {
  setState((draft) => {
    for (const id of Object.keys(draft.unseen).map(Number)) {
      if (isOpen(id)) delete draft.unseen[id];
    }
  });
}

function showToast(href: string, name: string, text: string, image: string | null) {
  // A function, so that the toaster owns what it shows and disposes of it.
  toast.custom(
    (id) =>
      (() =>
        createComponent(CustomToast, {
          id,
          href,
          senderName: name,
          senderMessage: text,
          image,
        })) as unknown as JSX.Element,
  );
}

async function announce(message: Message) {
  const memory = chatMemory;
  // Only messages from our own account can be echoes of this device.
  if (message.senderId === userId) {
    const ownDeviceId = Number(await cryptoStore.getDeviceId());
    if (memory !== chatMemory) return;
    const payload = parseStoredMessagePayload(message.content);
    if (isRatchetMessagePayload(payload) && payload.senderDeviceId === ownDeviceId) return;
  }
  const contactId = message.senderId === userId ? message.recipientId : message.senderId;
  const contact = state.friends.find(({ id }) => id === contactId);
  if (!contact || isOpen(contactId)) {
    return;
  }
  const [outcome] = await memory.resolve([message], userId, contactId).catch(() => []);
  if (memory !== chatMemory) return;
  const text = outcome?.ok ? outcome.plaintext : "You received an encrypted message.";
  showToast(
    `/dashboard/chat/${chatIdFor(userId, contactId)}`,
    contact.username,
    text,
    contact.picture,
  );
  setState((draft) => {
    draft.unseen[contactId] = (draft.unseen[contactId] ?? 0) + 1;
  });
}

/** Hands over refused text, once. */
export function takeReturned(contactId: number) {
  let text: string | undefined;
  setState((draft) => {
    text = draft.returned[contactId];
    delete draft.returned[contactId];
  });
  return text;
}

export const refreshFriends = coalesce(async () => {
  const memory = chatMemory;
  await Promise.allSettled([
    api.friends().then((friends) => {
      if (memory !== chatMemory) return;
      setState((draft) => {
        reconcile(friends, "id")(draft.friends);
        draft.friendsLoaded = true;
      });
    }),
    api.friendRequests().then((requests) => {
      if (memory !== chatMemory) return;
      setState((draft) => {
        reconcile(requests, "id")(draft.requests);
        draft.requestsLoaded = true;
      });
    }),
  ]);
});

/** Try again what couldn't be read: who is trusted may have changed. */
export const retryUnreadable = () =>
  setState((draft) => {
    draft.retries += 1;
  });

function deliver(messages: Message[], sent?: OutboxRecord) {
  let hasStranger = false;
  setState((draft) => {
    for (const message of messages) {
      const contactId = message.senderId === userId ? message.recipientId : message.senderId;
      const friend = draft.friends.find(({ id }) => id === contactId);
      if (!friend) {
        hasStranger = true;
      } else if (message.id > (friend.lastMessage?.id ?? 0)) {
        friend.lastMessage = message;
      }
    }
  });
  // Also when nothing arrived: what is waiting to be sent may have changed.
  for (const listener of deliveries) {
    listener(messages, sent);
  }
  return hasStranger;
}

async function flush() {
  const memory = chatMemory;
  const { rejected } = await flushOutbox(
    (clientMessageId) => {
      if (memory === chatMemory) sentHere.add(clientMessageId);
    },
    ({ message, record }) => {
      if (memory !== chatMemory) return;
      deliver([message], record);
      removePending(record.id);
    },
    (clientMessageId) => {
      if (memory === chatMemory) sentHere.delete(clientMessageId);
    },
  );
  if (memory !== chatMemory) return;
  for (const { record, reason } of rejected) {
    removePending(record.id);
    const to = record.input.receiverId;
    setState((draft) => {
      const earlier = draft.returned[to];
      draft.returned[to] = earlier ? `${earlier}\n${record.plaintext}` : record.plaintext;
    });
    toast.error(`Failed to send message: ${reason}`, { id: "message-error" });
  }
  deliver([]);
}

/** Sends what is waiting. Receiving is left to `sync`. */
export const sendWaiting = coalesce(async () => {
  if (!ready) return;
  const memory = chatMemory;
  try {
    await flush();
  } catch (error) {
    console.error("Outbox:", error);
    if (memory === chatMemory) deliver([]);
  }
});

export const sync = coalesce(async () => {
  if (!ready) return;
  // A trailing call may already have been satisfied by the preceding fetch.
  const shouldFetch = syncRequired || lookBack || announced.size > 0;
  syncRequired = false;
  const memory = chatMemory;
  const account = userId;
  const overlap = lookBack;
  lookBack = false;
  const received: Message[] = [];
  const arrived: Message[] = [];
  const expected = [...announced];
  try {
    await flush();
    if (memory !== chatMemory) return;
    // Keep the opportunistic outbox drain, even when no receive work remains.
    if (!shouldFetch && !syncRequired && !lookBack && announced.size === 0) return;
    const result = await syncMessages(account, {
      after: cursor,
      overlap,
      onMessage: (message, outcome) => {
        if (memory !== chatMemory) return;
        memory.save(message, outcome);
        received.push(message);
        if (announced.delete(message.id)) {
          arrived.push(message);
        }
      },
    });
    if (memory !== chatMemory) return;
    cursor = result.cursor;
    if (expected.some((id) => announced.has(id)) && !overlap) {
      // Its id came before ones already seen.
      lookBack = true;
      void sync();
    } else {
      for (const id of expected) announced.delete(id);
    }
  } catch (error) {
    if (memory !== chatMemory) return;
    syncRequired = true;
    lookBack ||= overlap;
    if (!(error instanceof ApiError)) {
      console.error("Sync:", error);
    }
  }
  const hasStranger = deliver(received);
  // Only now: until a sync has ended, nothing else may decrypt. Also after a
  // failure, to show what is stored on this device.
  setState((draft) => {
    draft.revision += 1;
  });
  if (hasStranger) {
    await refreshFriends();
  }
  if (memory !== chatMemory) return;
  if (overlap) {
    retryUnreadable();
  }
  for (const message of arrived) {
    if (memory !== chatMemory) return;
    await announce(message);
  }
});

/** For when something may have been missed, rather than announced. */
function catchUp() {
  lookBack = true;
  void sync();
}

/** Called once this browser is known to hold this account's keys. */
export function deviceReady() {
  ready = true;
  syncRequired = true;
  void sync();
}

export type DeviceCheck = "ready" | "setup" | "other-account";

/** Whether this browser holds working keys for this account. */
export async function checkDevice(user: Pick<SafeUser, "id">) {
  const [deviceId, identity, preKey, owner] = await Promise.all([
    cryptoStore.getDeviceId(),
    sessionStore.getIdentityKeys(),
    sessionStore.getActiveSignedPreKey(),
    cryptoStore.getOwner(),
  ]);
  if (owner !== null && owner !== user.id) {
    return "other-account";
  }
  if (!deviceId || !identity || !preKey) {
    return "setup";
  }
  try {
    const { device } = await transport.getDeviceState(Number(deviceId));
    if (
      device.publicKey !== encodeBase64(identity.dhKeyPair.publicKey) ||
      device.identitySigningPublicKey !== encodeBase64(identity.signingKeyPair.publicKey)
    ) {
      // A restored or reset database can reuse a device ID for different keys.
      return owner === null ? "other-account" : "setup";
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      // Either removed from this account, or (for keys from before owners
      // were recorded) another account's. The second must never be reused.
      return owner === null ? "other-account" : "setup";
    }
    // A network problem must not send anyone through setup again.
    if (owner === null) {
      throw error;
    }
    return "ready";
  }
  await cryptoStore.saveOwner(user.id);
  await maintainDeviceKeys(Number(deviceId)).catch((error) =>
    console.error("Key maintenance:", error),
  );
  return "ready";
}

configureTransport(transport);

/** Connects this tab. Returns a function that disconnects it. */
export function startChat(id: number) {
  userId = id;
  chatMemory = createChatMemory();
  ready = false;
  announced.clear();
  sentHere.clear();
  cursor = undefined;
  lookBack = true;
  syncRequired = true;
  deviceDirectory.forget();
  setState(initial);

  let disconnect: (() => void) | undefined;
  const memory = chatMemory;
  let isConnected = () => false;
  let stopped = false;
  void refreshFriends();
  // While realtime is connected it says when there is something to fetch.
  const wake = () => {
    if (document.visibilityState !== "visible") {
      return;
    }
    if (!isConnected()) {
      catchUp();
      void refreshFriends();
    } else {
      void sendWaiting();
    }
  };
  const online = () => {
    catchUp();
    void refreshFriends();
  };
  window.addEventListener("online", online);
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  // In case realtime is blocked or down.
  const timer = setInterval(wake, 60_000);
  void import("pusher-js")
    .then(({ default: Pusher }) => {
      if (stopped) return;
      const pusher = new Pusher(import.meta.env.VITE_PUSHER_KEY, {
        cluster: import.meta.env.VITE_PUSHER_CLUSTER,
        enabledTransports: ["ws", "wss"],
        channelAuthorization: {
          transport: "ajax",
          endpoint: `${API_ORIGIN}/pusher/auth`,
          customHandler: async ({ socketId, channelName }, callback) => {
            try {
              const response = await fetch(`${API_ORIGIN}/pusher/auth`, {
                method: "POST",
                credentials: "include",
                body: new URLSearchParams({
                  socket_id: socketId,
                  channel_name: channelName,
                }),
              });
              if (!response.ok) {
                throw new Error(`Realtime sign-in failed (${response.status}).`);
              }
              callback(null, await response.json());
            } catch (error) {
              callback(error as Error, null);
            }
          },
        },
      });
      const channel = pusher.subscribe(`private-user__${id}`);
      isConnected = () => pusher.connection.state === "connected" && channel.subscribed;
      // Also fires after a reconnect, which is when messages may have been missed.
      channel.bind("pusher:subscription_succeeded", () => {
        deviceDirectory.forget();
        catchUp();
        void refreshFriends();
      });
      channel.bind("message", (event: { id: number; clientMessageId?: string }) => {
        if (event.clientMessageId !== undefined && sentHere.delete(event.clientMessageId)) {
          return;
        }
        announced.add(event.id);
        void sync();
      });
      channel.bind("devices", () => {
        deviceDirectory.forget();
        retryUnreadable();
      });
      channel.bind(
        "incoming_friend_request",
        (request: { senderName: string; senderImage: string | null }) => {
          if (window.location.pathname !== "/dashboard/requests") {
            showToast(
              "/dashboard/requests",
              request.senderName,
              "Sent you a friend request",
              request.senderImage,
            );
          }
          void refreshFriends();
        },
      );
      channel.bind("new_friend", refreshFriends);

      disconnect = () => {
        pusher.disconnect();
      };
    })
    .catch((error) => console.error("Realtime:", error));

  return () => {
    stopped = true;
    ready = false;
    if (memory === chatMemory) chatMemory = createChatMemory();
    clearInterval(timer);
    window.removeEventListener("online", online);
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
    disconnect?.();
  };
}
