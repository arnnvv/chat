import {
  CONFIG_STORE_NAME,
  getCryptoDB,
  IDENTITY_KEY_STORE_NAME,
  MESSAGE_CACHE_STORE_NAME,
  ONE_TIME_PREKEY_STORE_NAME,
  OUTBOX_STORE_NAME,
  RATCHET_SESSION_STORE_NAME,
  SIGNED_PREKEY_STORE_NAME,
  TRUSTED_DEVICE_STORE_NAME,
  TRUSTED_PASSKEY_STORE_NAME,
} from "@chat/core/crypto-store";
import type { RatchetSession } from "@chat/core/double-ratchet";
import { decodeBase64, encodeBase64 } from "@chat/core/encoding";
import type { KeyPair } from "@chat/core/primitives";
import type { SendMessageInput } from "@chat/core/types";
import type { X3DHTransportData } from "@chat/core/wire-format";

interface SerializedKeyPair {
  privateKey: string;
  publicKey: string;
}

interface IdentityKeyRecord {
  signingKeyPair: SerializedKeyPair;
  dhKeyPair: SerializedKeyPair;
}

interface SignedPreKeyRecord {
  id: number;
  keyPair: SerializedKeyPair;
  kemKeyPair?: SerializedKeyPair;
  signature: string;
  createdAt: number;
  isActive: boolean;
  deactivatedAt?: number;
}

interface OneTimePreKeyRecord {
  id: number;
  keyPair: SerializedKeyPair;
}

interface RatchetSessionRecord {
  remoteDeviceId: number;
  dhKeyPair: SerializedKeyPair;
  remoteDHPublicKey: string | null;
  rootKey: string;
  sendingChainKey: string | null;
  sendMessageNumber: number;
  receivingChainKey: string | null;
  recvMessageNumber: number;
  previousSendingChainLength: number;
  associatedData: string;
  remoteIdentityDHKey: string;
  handshakeEphemeralKey: string;
  pendingPreKey: X3DHTransportData | null;
  skippedKeys: Array<{ key: string; messageKey: string; timestamp: number }>;
}

/** A handshake someone already used with us, so it can't be replayed. */
export interface UsedHandshake {
  ephemeralKey: string;
  signedPreKeyId: number;
}

/**
 * Everything known about one remote device. `sessions[0]` is used for sending.
 * Older ones are kept for receiving, because when both sides start a chat at
 * once each briefly holds a session the other isn't sending on.
 */
export interface DeviceSessions {
  sessions: RatchetSession[];
  usedHandshakes: UsedHandshake[];
}

interface DeviceSessionsRecord {
  remoteDeviceId: number;
  sessions: RatchetSessionRecord[];
  usedHandshakes: UsedHandshake[];
}

const MAX_SESSIONS_PER_DEVICE = 5;

interface MessageCacheRecord {
  id: string;
  messageId: number;
  deviceId: number;
  plaintext: string;
  updatedAt: number;
  /** Absent on records from before text was bound to its message. */
  digest?: string;
  sentAt?: number | null;
}

export interface CachedMessage {
  plaintext: string;
  digest: string;
  sentAt: number | null;
}

/** A message that is encrypted and saved, but not yet accepted by the server. */
export interface OutboxRecord {
  id: string;
  createdAt: number;
  plaintext: string;
  digest: string;
  input: SendMessageInput;
}

/** Writes text for a message, refusing to replace a different message's. */
function putCachedMessage(
  transaction: IDBTransaction,
  deviceId: number,
  messageId: number,
  entry: CachedMessage,
  onConflict: "abort" | "skip",
) {
  const store = transaction.objectStore(MESSAGE_CACHE_STORE_NAME);
  const id = `${deviceId}:${messageId}`;
  const existing = store.get(id);
  existing.onsuccess = () => {
    const record = existing.result as MessageCacheRecord | undefined;
    if (record && record.digest !== entry.digest) {
      if (onConflict === "abort") {
        transaction.abort();
      }
      return;
    }
    store.put({
      id,
      messageId,
      deviceId,
      updatedAt: Date.now(),
      ...entry,
    } satisfies MessageCacheRecord);
  };
}

function serializeKeyPair(keyPair: KeyPair): SerializedKeyPair {
  return {
    privateKey: encodeBase64(keyPair.privateKey),
    publicKey: encodeBase64(keyPair.publicKey),
  };
}

function deserializeKeyPair(keyPair: SerializedKeyPair): KeyPair {
  return {
    privateKey: decodeBase64(keyPair.privateKey),
    publicKey: decodeBase64(keyPair.publicKey),
  };
}

function serializeSession(session: RatchetSession): RatchetSessionRecord {
  return {
    remoteDeviceId: session.remoteDeviceId,
    dhKeyPair: serializeKeyPair(session.dhKeyPair),
    remoteDHPublicKey: session.remoteDHPublicKey
      ? encodeBase64(session.remoteDHPublicKey)
      : null,
    rootKey: encodeBase64(session.rootKey),
    sendingChainKey: session.sendingChainKey
      ? encodeBase64(session.sendingChainKey)
      : null,
    sendMessageNumber: session.sendMessageNumber,
    receivingChainKey: session.receivingChainKey
      ? encodeBase64(session.receivingChainKey)
      : null,
    recvMessageNumber: session.recvMessageNumber,
    previousSendingChainLength: session.previousSendingChainLength,
    associatedData: encodeBase64(session.associatedData),
    remoteIdentityDHKey: encodeBase64(session.remoteIdentityDHKey),
    handshakeEphemeralKey: encodeBase64(session.handshakeEphemeralKey),
    pendingPreKey: session.pendingPreKey,
    skippedKeys: Array.from(session.skippedKeys, ([key, entry]) => ({
      key,
      messageKey: encodeBase64(entry.messageKey),
      timestamp: entry.timestamp,
    })),
  };
}

function deserializeSession(session: RatchetSessionRecord): RatchetSession {
  return {
    remoteDeviceId: session.remoteDeviceId,
    dhKeyPair: deserializeKeyPair(session.dhKeyPair),
    remoteDHPublicKey: session.remoteDHPublicKey
      ? decodeBase64(session.remoteDHPublicKey)
      : null,
    rootKey: decodeBase64(session.rootKey),
    sendingChainKey: session.sendingChainKey
      ? decodeBase64(session.sendingChainKey)
      : null,
    sendMessageNumber: session.sendMessageNumber,
    receivingChainKey: session.receivingChainKey
      ? decodeBase64(session.receivingChainKey)
      : null,
    recvMessageNumber: session.recvMessageNumber,
    previousSendingChainLength: session.previousSendingChainLength,
    skippedKeys: new Map(
      session.skippedKeys.map((entry) => [
        entry.key,
        {
          messageKey: decodeBase64(entry.messageKey),
          timestamp: entry.timestamp,
        },
      ]),
    ),
    associatedData: decodeBase64(session.associatedData),
    remoteIdentityDHKey: decodeBase64(session.remoteIdentityDHKey),
    handshakeEphemeralKey: decodeBase64(session.handshakeEphemeralKey),
    pendingPreKey: session.pendingPreKey,
  };
}

function waitForRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("The change was refused."));
  });
}

function toDeviceRecord(
  remoteDeviceId: number,
  state: DeviceSessions,
): DeviceSessionsRecord {
  return {
    remoteDeviceId,
    sessions: state.sessions
      .slice(0, MAX_SESSIONS_PER_DEVICE)
      .map(serializeSession),
    usedHandshakes: state.usedHandshakes,
  };
}

async function clearStore(storeName: string) {
  const db = await getCryptoDB();
  const transaction = db.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).clear();
  await waitForTransaction(transaction);
}

export const sessionStore = {
  saveIdentityKeys: async (signingKeyPair: KeyPair, dhKeyPair: KeyPair) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(IDENTITY_KEY_STORE_NAME, "readwrite");
    const store = transaction.objectStore(IDENTITY_KEY_STORE_NAME);
    store.put(
      {
        signingKeyPair: serializeKeyPair(signingKeyPair),
        dhKeyPair: serializeKeyPair(dhKeyPair),
      } satisfies IdentityKeyRecord,
      "identityKeys",
    );
    await waitForTransaction(transaction);
  },

  getIdentityKeys: async (): Promise<{
    signingKeyPair: KeyPair;
    dhKeyPair: KeyPair;
  } | null> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(IDENTITY_KEY_STORE_NAME, "readonly");
    const store = transaction.objectStore(IDENTITY_KEY_STORE_NAME);
    const record = (await waitForRequest(store.get("identityKeys"))) as
      | IdentityKeyRecord
      | undefined;
    await waitForTransaction(transaction);

    if (!record) {
      return null;
    }

    return {
      signingKeyPair: deserializeKeyPair(record.signingKeyPair),
      dhKeyPair: deserializeKeyPair(record.dhKeyPair),
    };
  },

  saveSignedPreKey: async (
    id: number,
    keyPair: KeyPair,
    kemKeyPair: KeyPair,
    signature: Uint8Array,
    options?: {
      createdAt?: number;
      isActive?: boolean;
    },
  ) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(SIGNED_PREKEY_STORE_NAME, "readwrite");
    const store = transaction.objectStore(SIGNED_PREKEY_STORE_NAME);
    store.put({
      id,
      keyPair: serializeKeyPair(keyPair),
      kemKeyPair: serializeKeyPair(kemKeyPair),
      signature: encodeBase64(signature),
      createdAt: options?.createdAt ?? Date.now(),
      isActive: options?.isActive ?? true,
    } satisfies SignedPreKeyRecord);
    await waitForTransaction(transaction);
  },

  getSignedPreKey: async (
    id: number,
  ): Promise<{
    keyPair: KeyPair;
    kemKeyPair: KeyPair | null;
    signature: Uint8Array;
    createdAt: number;
    isActive: boolean;
  } | null> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(SIGNED_PREKEY_STORE_NAME, "readonly");
    const store = transaction.objectStore(SIGNED_PREKEY_STORE_NAME);
    const record = (await waitForRequest(store.get(id))) as
      | SignedPreKeyRecord
      | undefined;
    await waitForTransaction(transaction);

    if (!record) {
      return null;
    }

    return {
      keyPair: deserializeKeyPair(record.keyPair),
      kemKeyPair: record.kemKeyPair
        ? deserializeKeyPair(record.kemKeyPair)
        : null,
      signature: decodeBase64(record.signature),
      createdAt: record.createdAt,
      isActive: record.isActive,
    };
  },

  markSignedPreKeyInactive: async (id: number) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(SIGNED_PREKEY_STORE_NAME, "readwrite");
    const store = transaction.objectStore(SIGNED_PREKEY_STORE_NAME);
    const record = (await waitForRequest(store.get(id))) as
      | SignedPreKeyRecord
      | undefined;
    if (record) {
      store.put({
        ...record,
        isActive: false,
        deactivatedAt: Date.now(),
      } satisfies SignedPreKeyRecord);
    }
    await waitForTransaction(transaction);
  },

  /**
   * Deletes signed pre-key private keys that were retired more than
   * `gracePeriodMs` ago, so a later device compromise cannot recover
   * old handshakes. Records retired before timestamps existed get one now.
   */
  pruneInactiveSignedPreKeys: async (gracePeriodMs: number) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(SIGNED_PREKEY_STORE_NAME, "readwrite");
    const store = transaction.objectStore(SIGNED_PREKEY_STORE_NAME);
    const records = (await waitForRequest(
      store.getAll(),
    )) as SignedPreKeyRecord[];
    const now = Date.now();

    for (const record of records) {
      if (record.isActive) {
        continue;
      }
      if (record.deactivatedAt === undefined) {
        store.put({ ...record, deactivatedAt: now });
      } else if (now - record.deactivatedAt > gracePeriodMs) {
        store.delete(record.id);
      }
    }

    await waitForTransaction(transaction);
  },

  getActiveSignedPreKey: async (): Promise<{
    id: number;
    keyPair: KeyPair;
    kemKeyPair: KeyPair | null;
    signature: Uint8Array;
    createdAt: number;
  } | null> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(SIGNED_PREKEY_STORE_NAME, "readonly");
    const store = transaction.objectStore(SIGNED_PREKEY_STORE_NAME);
    const records = (await waitForRequest(
      store.getAll(),
    )) as SignedPreKeyRecord[];
    await waitForTransaction(transaction);

    const active = records
      .sort((a, b) => b.createdAt - a.createdAt)
      .find((record) => record.isActive);

    if (!active) {
      return null;
    }

    return {
      id: active.id,
      keyPair: deserializeKeyPair(active.keyPair),
      kemKeyPair: active.kemKeyPair
        ? deserializeKeyPair(active.kemKeyPair)
        : null,
      signature: decodeBase64(active.signature),
      createdAt: active.createdAt,
    };
  },

  saveOneTimePreKeys: async (keys: Array<{ id: number; keyPair: KeyPair }>) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(ONE_TIME_PREKEY_STORE_NAME, "readwrite");
    const store = transaction.objectStore(ONE_TIME_PREKEY_STORE_NAME);

    for (const key of keys) {
      store.put({
        id: key.id,
        keyPair: serializeKeyPair(key.keyPair),
      } satisfies OneTimePreKeyRecord);
    }

    await waitForTransaction(transaction);
  },

  getOneTimePreKey: async (id: number): Promise<KeyPair | null> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(ONE_TIME_PREKEY_STORE_NAME, "readonly");
    const store = transaction.objectStore(ONE_TIME_PREKEY_STORE_NAME);
    const record = (await waitForRequest(store.get(id))) as
      | OneTimePreKeyRecord
      | undefined;
    await waitForTransaction(transaction);

    return record ? deserializeKeyPair(record.keyPair) : null;
  },

  countOneTimePreKeys: async () => {
    const db = await getCryptoDB();
    const transaction = db.transaction(ONE_TIME_PREKEY_STORE_NAME, "readonly");
    const count = await waitForRequest(
      transaction.objectStore(ONE_TIME_PREKEY_STORE_NAME).count(),
    );
    await waitForTransaction(transaction);
    return count;
  },

  getDeviceSessions: async (
    remoteDeviceId: number,
  ): Promise<DeviceSessions> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(RATCHET_SESSION_STORE_NAME, "readonly");
    const record = (await waitForRequest(
      transaction.objectStore(RATCHET_SESSION_STORE_NAME).get(remoteDeviceId),
    )) as DeviceSessionsRecord | undefined;

    return {
      sessions: record?.sessions.map(deserializeSession) ?? [],
      usedHandshakes: record?.usedHandshakes ?? [],
    };
  },

  saveDeviceSessions: async (remoteDeviceId: number, state: DeviceSessions) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(RATCHET_SESSION_STORE_NAME, "readwrite");
    transaction
      .objectStore(RATCHET_SESSION_STORE_NAME)
      .put(toDeviceRecord(remoteDeviceId, state));
    await waitForTransaction(transaction);
  },

  /**
   * Records a decrypted message in one transaction, so a crash can't advance
   * the ratchet without keeping the text, or keep a spent one-time key.
   */
  commitDecryption: async (input: {
    remoteDeviceId: number;
    ownDeviceId: number;
    messageId: number;
    cached: CachedMessage;
    state: DeviceSessions;
    consumedOneTimePreKeyId?: number;
  }) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(
      [
        RATCHET_SESSION_STORE_NAME,
        MESSAGE_CACHE_STORE_NAME,
        ONE_TIME_PREKEY_STORE_NAME,
        SIGNED_PREKEY_STORE_NAME,
      ],
      "readwrite",
    );
    const done = waitForTransaction(transaction);

    // Once a signed pre-key is gone its handshakes can't be accepted anyway.
    const liveSignedPreKeys = new Set(
      await waitForRequest(
        transaction.objectStore(SIGNED_PREKEY_STORE_NAME).getAllKeys(),
      ),
    );
    transaction.objectStore(RATCHET_SESSION_STORE_NAME).put(
      toDeviceRecord(input.remoteDeviceId, {
        ...input.state,
        usedHandshakes: input.state.usedHandshakes.filter((used) =>
          liveSignedPreKeys.has(used.signedPreKeyId),
        ),
      }),
    );
    putCachedMessage(
      transaction,
      input.ownDeviceId,
      input.messageId,
      input.cached,
      "abort",
    );
    if (input.consumedOneTimePreKeyId !== undefined) {
      transaction
        .objectStore(ONE_TIME_PREKEY_STORE_NAME)
        .delete(input.consumedOneTimePreKeyId);
    }
    await done;
  },

  /** Text for this message, or null if none is stored for exactly it. */
  getCachedMessage: async (
    messageId: number,
    deviceId: number,
    digest: string,
  ): Promise<{ plaintext: string; sentAt: number | null } | null> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(MESSAGE_CACHE_STORE_NAME, "readwrite");
    const store = transaction.objectStore(MESSAGE_CACHE_STORE_NAME);
    const done = waitForTransaction(transaction);
    const record = (await waitForRequest(
      store.get(`${deviceId}:${messageId}`),
    )) as MessageCacheRecord | undefined;
    if (record && record.digest === undefined) {
      // History from before the upgrade: bind it to the message it is shown
      // for now, so it can't move to another one later.
      store.put({ ...record, digest });
    }
    await done;

    return record && (record.digest ?? digest) === digest
      ? { plaintext: record.plaintext, sentAt: record.sentAt ?? null }
      : null;
  },

  /**
   * Saves every recipient's advanced ratchet together with the ciphertext, so
   * a crash can neither lose the message nor reuse its keys.
   */
  commitEncryption: async (
    states: Array<{ remoteDeviceId: number; state: DeviceSessions }>,
    record: OutboxRecord,
  ) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(
      [RATCHET_SESSION_STORE_NAME, OUTBOX_STORE_NAME],
      "readwrite",
    );
    const sessions = transaction.objectStore(RATCHET_SESSION_STORE_NAME);
    for (const { remoteDeviceId, state } of states) {
      sessions.put(toDeviceRecord(remoteDeviceId, state));
    }
    transaction.objectStore(OUTBOX_STORE_NAME).put(record);
    await waitForTransaction(transaction);
  },

  listOutbox: async (): Promise<OutboxRecord[]> => {
    const db = await getCryptoDB();
    const transaction = db.transaction(OUTBOX_STORE_NAME, "readonly");
    const records = (await waitForRequest(
      transaction.objectStore(OUTBOX_STORE_NAME).getAll(),
    )) as OutboxRecord[];
    return records.sort((a, b) => a.createdAt - b.createdAt);
  },

  removeFromOutbox: async (id: string) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(OUTBOX_STORE_NAME, "readwrite");
    transaction.objectStore(OUTBOX_STORE_NAME).delete(id);
    await waitForTransaction(transaction);
  },

  /** Moves a sent message from the outbox into history in one step. */
  completeOutbox: async (
    record: OutboxRecord,
    ownDeviceId: number,
    messageId: number,
  ) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(
      [OUTBOX_STORE_NAME, MESSAGE_CACHE_STORE_NAME],
      "readwrite",
    );
    transaction.objectStore(OUTBOX_STORE_NAME).delete(record.id);
    // The id comes from the server, so it must not displace existing text.
    putCachedMessage(
      transaction,
      ownDeviceId,
      messageId,
      {
        plaintext: record.plaintext,
        digest: record.digest,
        sentAt: record.createdAt,
      },
      "skip",
    );
    await waitForTransaction(transaction);
  },

  clearAll: async () => {
    await Promise.all([
      clearStore(CONFIG_STORE_NAME),
      clearStore(IDENTITY_KEY_STORE_NAME),
      clearStore(SIGNED_PREKEY_STORE_NAME),
      clearStore(ONE_TIME_PREKEY_STORE_NAME),
      clearStore(RATCHET_SESSION_STORE_NAME),
      clearStore(MESSAGE_CACHE_STORE_NAME),
      clearStore(OUTBOX_STORE_NAME),
      clearStore(TRUSTED_DEVICE_STORE_NAME),
      clearStore(TRUSTED_PASSKEY_STORE_NAME),
    ]);
  },
};
