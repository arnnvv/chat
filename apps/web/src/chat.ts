import { cryptoStore } from "@chat/core/crypto-store";
import {
  configureTransport,
  decryptConversationMessage,
  flushOutbox,
  maintainDeviceKeys,
  syncMessages,
} from "@chat/core/engine";
import { sessionStore } from "@chat/core/session-store";
import {
  ApiError,
  chatIdFor,
  type Friend,
  type FriendRequestInfo,
  type Message,
  type SafeUser,
} from "@chat/core/types";
import {
  isRatchetMessagePayload,
  parseStoredMessagePayload,
} from "@chat/core/wire-format";
import Pusher from "pusher-js";
import { createElement, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { API_ORIGIN, api, transport } from "@/api";
import { CustomToast } from "@/components/CustomToast";

export interface ChatState {
  /** Changes whenever new messages may be readable. 0 until the first sync. */
  revision: number;
  /** Whether friends and requests have been fetched. */
  loaded: boolean;
  friends: Friend[];
  requests: FriendRequestInfo[];
  /** Messages that arrived in chats that weren't open, per contact. */
  unseen: Record<number, number>;
  /** Text the server refused, per contact, waiting to be put back. */
  returned: Record<number, string>;
}

const initial: ChatState = {
  revision: 0,
  loaded: false,
  friends: [],
  requests: [],
  unseen: {},
  returned: {},
};

let state = initial;
let userId = 0;
let ready = false;
/** Announced over realtime, but not yet fetched. */
const announced = new Set<number>();
const listeners = new Set<() => void>();

function update(change: Partial<ChatState>) {
  state = { ...state, ...change };
  for (const listener of listeners) {
    listener();
  }
}

export function useChat() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

const isOpen = (contactId: number) =>
  window.location.pathname
    .split("/")
    .at(-1)
    ?.split("--")
    .map(Number)
    .includes(contactId) ?? false;

/** Called on navigation. */
export function clearUnseen() {
  const entries = Object.entries(state.unseen);
  const rest = entries.filter(([id]) => !isOpen(Number(id)));
  if (rest.length !== entries.length) {
    update({ unseen: Object.fromEntries(rest) });
  }
}

function showToast(
  href: string,
  name: string,
  text: string,
  image: string | null,
) {
  toast.custom((id) =>
    createElement(CustomToast, {
      t: { id },
      href,
      senderName: name,
      senderMessage: text,
      image,
    }),
  );
}

async function announce(message: Message) {
  const ownDeviceId = Number(await cryptoStore.getDeviceId());
  const payload = parseStoredMessagePayload(message.content);
  if (
    message.senderId === userId &&
    isRatchetMessagePayload(payload) &&
    payload.senderDeviceId === ownDeviceId
  ) {
    return;
  }
  const contactId =
    message.senderId === userId ? message.recipientId : message.senderId;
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
  showToast(
    `/dashboard/chat/${chatIdFor(userId, contactId)}`,
    contact.username,
    text,
    contact.picture,
  );
  update({
    unseen: {
      ...state.unseen,
      [contactId]: (state.unseen[contactId] ?? 0) + 1,
    },
  });
}

/** Hands over refused text, once. */
export function takeReturned(contactId: number) {
  const { [contactId]: text, ...rest } = state.returned;
  if (text !== undefined) {
    update({ returned: rest });
  }
  return text;
}

/** Runs `task` again afterwards if it was asked for while already running. */
function coalesce(task: () => Promise<void>) {
  let running: Promise<void> | null = null;
  let again = false;
  const run = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await task();
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  };
  return run;
}

export const refreshFriends = coalesce(async () => {
  try {
    const [friends, requests] = await Promise.all([
      api.friends(),
      api.friendRequests(),
    ]);
    update({ friends, requests, loaded: true });
  } catch {
    // Kept as it was; the next sync tries again.
  }
});

export const sync = coalesce(async () => {
  if (!ready) {
    return;
  }
  try {
    const { rejected } = await flushOutbox();
    for (const { record, reason } of rejected) {
      const to = record.input.receiverId;
      const earlier = state.returned[to];
      update({
        returned: {
          ...state.returned,
          [to]: earlier ? `${earlier}\n${record.plaintext}` : record.plaintext,
        },
      });
      toast.error(`Failed to send message: ${reason}`, { id: "message-error" });
    }
    const arrived: Message[] = [];
    const fresh = await syncMessages(userId, (message) => {
      if (announced.delete(message.id)) {
        arrived.push(message);
      }
    });
    update({ revision: state.revision + 1 });
    if (fresh.length > 0 || arrived.length > 0) {
      await refreshFriends();
    }
    for (const message of arrived) {
      await announce(message);
    }
  } catch (error) {
    if (!(error instanceof ApiError)) {
      console.error("Sync:", error);
    }
    // Still let what is stored on this device be shown.
    update({ revision: state.revision + 1 });
  }
});

/** Called once this browser is known to hold this account's keys. */
export function deviceReady() {
  ready = true;
  void sync();
}

export type DeviceCheck = "ready" | "setup" | "other-account";

/** Whether this browser holds working keys for this account. */
export async function checkDevice(user: SafeUser): Promise<DeviceCheck> {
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
    await transport.getDeviceState(Number(deviceId));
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
export function startChat(user: SafeUser) {
  userId = user.id;
  ready = false;
  announced.clear();
  update(initial);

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
  const channel = pusher.subscribe(`private-user__${user.id}`);
  // Also fires after a reconnect, which is when messages may have been missed.
  channel.bind("pusher:subscription_succeeded", sync);
  channel.bind("message", (event: { id: number }) => {
    announced.add(event.id);
    void sync();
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

  const wake = () => {
    if (document.visibilityState === "visible") {
      void sync();
      void refreshFriends();
    }
  };
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  // In case realtime is blocked or down.
  const timer = setInterval(wake, 60_000);
  void refreshFriends();

  return () => {
    ready = false;
    clearInterval(timer);
    window.removeEventListener("online", wake);
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
    pusher.disconnect();
  };
}
