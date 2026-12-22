import { cryptoStore } from "@chat/core/crypto-store";
import { encodeBase64 } from "@chat/core/encoding";
import {
  configureTransport,
  decryptConversationMessage,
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
import Pusher from "pusher-js";
import { createComponent, createStore, reconcile } from "solid-js";
import { toast } from "solid-sonner";

import { API_ORIGIN, api, transport } from "@/api";
import { CustomToast } from "@/components/CustomToast";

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
  /** Each list can load successfully even when the other request fails. */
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
/** Invalidates asynchronous work from a previous account or dashboard lifetime. */
export let chatGeneration = 0;
/** Announced over realtime, but not yet fetched. */
const announced = new Set<number>();
/** Sent by this tab, so their echoes say nothing new. */
const sentHere = new Set<string>();
/** How far this tab has got. Other tabs get further on their own. */
let cursor: number | undefined;
/** Whether the next sync should also look a little further back. */
let lookBack = true;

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
  const generation = chatGeneration;
  // Only messages from our own account can be echoes of this device.
  if (message.senderId === userId) {
    const ownDeviceId = Number(await cryptoStore.getDeviceId());
    if (generation !== chatGeneration) return;
    const payload = parseStoredMessagePayload(message.content);
    if (isRatchetMessagePayload(payload) && payload.senderDeviceId === ownDeviceId) return;
  }
  const contactId = message.senderId === userId ? message.recipientId : message.senderId;
  const contact = state.friends.find(({ id }) => id === contactId);
  if (!contact || isOpen(contactId)) {
    return;
  }
  const text = await decryptConversationMessage({
    message,
    currentUserId: userId,
    contactId,
  }).then(
    ({ plaintext }) => plaintext,
    () => "You received an encrypted message.",
  );
  if (generation !== chatGeneration) return;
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

/** Runs `task` again afterwards if it was asked for while already running. */
function coalesce(task: () => Promise<void>) {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    again = true;
    if (!running) {
      running = Promise.resolve().then(async () => {
        try {
          while (again) {
            again = false;
            await task();
          }
        } finally {
          running = null;
        }
      });
    }
    return running;
  };
}

export const refreshFriends = coalesce(async () => {
  const generation = chatGeneration;
  const [friends, requests] = await Promise.allSettled([api.friends(), api.friendRequests()]);
  if (generation !== chatGeneration) return;
  setState((draft) => {
    if (friends.status === "fulfilled") {
      reconcile(friends.value, "id")(draft.friends);
      draft.friendsLoaded = true;
    }
    if (requests.status === "fulfilled") {
      reconcile(requests.value, "id")(draft.requests);
      draft.requestsLoaded = true;
    }
  });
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
  const generation = chatGeneration;
  const { rejected } = await flushOutbox(
    (clientMessageId) => {
      if (generation === chatGeneration) sentHere.add(clientMessageId);
    },
    ({ message, record }) => {
      if (generation !== chatGeneration) return;
      deliver([message], record);
      removePending(record.id);
    },
    (clientMessageId) => {
      if (generation === chatGeneration) sentHere.delete(clientMessageId);
    },
  );
  if (generation !== chatGeneration) return;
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
  const generation = chatGeneration;
  try {
    await flush();
  } catch (error) {
    console.error("Outbox:", error);
    if (generation === chatGeneration) deliver([]);
  }
});

export const sync = coalesce(async () => {
  if (!ready) {
    return;
  }
  const generation = chatGeneration;
  const account = userId;
  const overlap = lookBack;
  lookBack = false;
  const received: Message[] = [];
  const arrived: Message[] = [];
  const expected = [...announced];
  try {
    await flush();
    if (generation !== chatGeneration) return;
    const result = await syncMessages(account, {
      after: cursor,
      overlap,
      onMessage: (message) => {
        if (generation !== chatGeneration) return;
        received.push(message);
        if (announced.delete(message.id)) {
          arrived.push(message);
        }
      },
    });
    if (generation !== chatGeneration) return;
    cursor = result.cursor;
    if (expected.some((id) => announced.has(id)) && !overlap) {
      // Its id came before ones already seen.
      lookBack = true;
      void sync();
    } else {
      for (const id of expected) announced.delete(id);
    }
  } catch (error) {
    if (generation !== chatGeneration) return;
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
  if (generation !== chatGeneration) return;
  if (overlap) {
    retryUnreadable();
  }
  for (const message of arrived) {
    if (generation !== chatGeneration) return;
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
  // Best effort, for the same reason.
  await maintainDeviceKeys(Number(deviceId)).catch((error) =>
    console.error("Key maintenance:", error),
  );
  return "ready";
}

configureTransport(transport);

/** Connects this tab. Returns a function that disconnects it. */
export function startChat(id: number) {
  const generation = ++chatGeneration;
  userId = id;
  ready = false;
  announced.clear();
  sentHere.clear();
  cursor = undefined;
  lookBack = true;
  deviceDirectory.forget();
  setState(initial);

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
  // Also fires after a reconnect, which is when messages may have been missed.
  channel.bind("pusher:subscription_succeeded", () => {
    if (generation !== chatGeneration) return;
    deviceDirectory.forget();
    catchUp();
    void refreshFriends();
  });
  channel.bind("message", (event: { id: number; clientMessageId?: string }) => {
    if (generation !== chatGeneration) return;
    if (event.clientMessageId !== undefined && sentHere.delete(event.clientMessageId)) {
      return;
    }
    announced.add(event.id);
    void sync();
  });
  channel.bind("devices", () => {
    if (generation !== chatGeneration) return;
    deviceDirectory.forget();
    retryUnreadable();
  });
  channel.bind(
    "incoming_friend_request",
    (request: { senderName: string; senderImage: string | null }) => {
      if (generation !== chatGeneration) return;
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
  channel.bind("new_friend", () => {
    if (generation === chatGeneration) void refreshFriends();
  });

  // While realtime is connected it says when there is something to fetch.
  const wake = () => {
    if (generation !== chatGeneration || document.visibilityState !== "visible") {
      return;
    }
    if (pusher.connection.state !== "connected" || !channel.subscribed) {
      catchUp();
      void refreshFriends();
    } else {
      void sendWaiting();
    }
  };
  const online = () => {
    if (generation !== chatGeneration) return;
    catchUp();
    void refreshFriends();
  };
  window.addEventListener("online", online);
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  // In case realtime is blocked or down.
  const timer = setInterval(wake, 60_000);
  void refreshFriends();

  return () => {
    if (generation === chatGeneration) {
      ready = false;
      chatGeneration += 1;
    }
    clearInterval(timer);
    window.removeEventListener("online", online);
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
    pusher.disconnect();
  };
}
