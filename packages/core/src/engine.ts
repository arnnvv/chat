import { cryptoStore } from "@chat/core/crypto-store";
import { createDeviceDirectory } from "@chat/core/device-directory";
import {
  initRatchetAsInitiator,
  initRatchetAsResponder,
  type RatchetSession,
  ratchetDecrypt,
  ratchetEncrypt,
} from "@chat/core/double-ratchet";
import { decodeBase64, encodeBase64 } from "@chat/core/encoding";
import { messageDigest, openEnvelope, sealEnvelope } from "@chat/core/envelope";
import {
  ed25519Sign,
  equal,
  generateKemKeyPair,
  generateX25519KeyPair,
  type KeyPair,
} from "@chat/core/primitives";
import {
  type CachedMessage,
  type DeviceSessions,
  type OutboxRecord,
  sessionStore,
} from "@chat/core/session-store";
import {
  deviceKeys,
  isUsable,
  loadTrustContext,
  type TrustedDevice,
  trustStateFor,
  trustStore,
} from "@chat/core/trust-store";
import {
  ApiError,
  type ChatTransport,
  type DeviceStateResponse,
  type Message,
  SEND_BATCH_BYTES,
  SEND_BATCH_LIMIT,
  type SendMessageResult,
} from "@chat/core/types";
import {
  envelopeToTransport,
  isRatchetMessagePayload,
  isRatchetRecipientPayload,
  parseStoredMessagePayload,
  type RatchetRecipientPayload,
  transportToEnvelope,
  type X3DHTransportData,
} from "@chat/core/wire-format";
import {
  buildAssociatedData,
  initiateX3DH,
  respondX3DH,
  signedPreKeySignatureMessage,
  verifySignedPreKey,
} from "@chat/core/x3dh";

const OPK_REFILL_THRESHOLD = 5;
const OPK_BATCH_SIZE = 20;
const SIGNED_PREKEY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a retired signed pre-key stays usable for in-flight handshakes. */
const SIGNED_PREKEY_GRACE_MS = 14 * 24 * 60 * 60 * 1000;
/** Ids are handed out before commit, so one can appear after a later one. */
const SYNC_OVERLAP = 20;
const fallbackLocks = new Map<string, Promise<void>>();

export type DecryptionFailureReason =
  | "untrusted-sender"
  | "not-encrypted"
  | "not-for-device"
  | "failed";

let configuredTransport: ChatTransport | null = null;

export function configureTransport(transport: ChatTransport) {
  configuredTransport = transport;
  deviceDirectory.forget();
}

function api() {
  if (!configuredTransport) {
    throw new Error("The chat engine has no transport.");
  }
  return configuredTransport;
}

/** Who has which devices, asked of the server as rarely as possible. */
export const deviceDirectory = createDeviceDirectory((contactId) =>
  api().getChatDevices(contactId),
);

export class DecryptionError extends Error {
  readonly reason: DecryptionFailureReason;
  constructor(reason: DecryptionFailureReason, message: string) {
    super(message);
    this.reason = reason;
    this.name = "DecryptionError";
  }
}

export function describeDecryptionFailure(error: unknown) {
  if (!(error instanceof DecryptionError)) {
    return "[Could not decrypt message]";
  }
  switch (error.reason) {
    case "untrusted-sender":
      return "[Sent from a new or changed device. Review this chat's security to read it.]";
    case "not-encrypted":
      return "[Rejected: this message was not end-to-end encrypted]";
    case "not-for-device":
      return "[Not encrypted for this device]";
    default:
      return "[Could not decrypt message]";
  }
}

export interface DecryptConversationMessageInput {
  message: Message;
  currentUserId: number;
  contactId: number;
}

function randomUint32() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

export function generateKeyId() {
  // PostgreSQL `integer` is signed 32-bit, so keep random key IDs in int31 range.
  const keyId = randomUint32() & 0x7fffffff;
  return keyId === 0 ? 1 : keyId;
}

async function getOwnDeviceId() {
  const ownDeviceId = await cryptoStore.getDeviceId();
  if (!ownDeviceId) {
    throw new Error("This device has not been configured for encryption.");
  }

  const parsed = Number.parseInt(ownDeviceId, 10);
  if (!Number.isInteger(parsed)) {
    throw new Error("Stored device ID is invalid.");
  }

  return parsed;
}

/**
 * Serialises every read-modify-write of one ratchet session. Uses the Web
 * Locks API so two open tabs cannot fork the same session's state.
 */
export async function withSessionLock<T>(remoteDeviceId: number, task: () => Promise<T>) {
  return withLock(`chat-ratchet-session:${remoteDeviceId}`, task);
}

async function withLock<T>(name: string, task: () => Promise<T>) {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) {
    return locks.request(name, task) as Promise<T>;
  }

  const previous = (fallbackLocks.get(name) ?? Promise.resolve()).catch(() => undefined);
  let release: (() => void) | undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  fallbackLocks.set(name, queued);

  await previous;

  try {
    return await task();
  } finally {
    release?.();
    if (fallbackLocks.get(name) === queued) {
      fallbackLocks.delete(name);
    }
  }
}

function isBoundTo(session: RatchetSession, identityDHKey: Uint8Array) {
  return equal(session.remoteIdentityDHKey, identityDHKey);
}

/** Holds several session locks, in a fixed order so nobody can deadlock. */
async function withSessionLocks<T>(deviceIds: number[], task: () => Promise<T>): Promise<T> {
  const [first, ...rest] = [...new Set(deviceIds)].sort((a, b) => a - b);
  return first === undefined ? task() : withSessionLock(first, () => withSessionLocks(rest, task));
}

/**
 * Encrypts for one device whose keys this browser has stored. The server's
 * key bundle is used only if its identity keys match the pinned ones. Saves
 * nothing: the caller holds the lock and commits the returned state.
 */
async function encryptForTrustedDevice(
  device: TrustedDevice,
  plaintext: Uint8Array,
  identityDHKey: KeyPair,
  state: DeviceSessions,
) {
  const pinnedDHKey = decodeBase64(device.identityDHKey);
  const pinnedSigningKey = decodeBase64(device.identitySigningKey);

  const boundSessions = state.sessions.filter((candidate) => isBoundTo(candidate, pinnedDHKey));
  let session = boundSessions.at(0);
  const olderSessions = boundSessions.slice(1);

  if (!session) {
    const bundle = await api().fetchKeyBundle(device.deviceId);
    const bundleSigningKey = decodeBase64(bundle.identitySigningKey);
    const bundleDHKey = decodeBase64(bundle.identityDHKey);
    if (!equal(bundleSigningKey, pinnedSigningKey) || !equal(bundleDHKey, pinnedDHKey)) {
      throw new Error(
        "The server returned identity keys that don't match the ones stored for this contact.",
      );
    }

    const signedPreKey = decodeBase64(bundle.signedPreKey.publicKey);
    const x3dhResult = await initiateX3DH(identityDHKey, {
      identityKey: pinnedSigningKey,
      identityDHKey: pinnedDHKey,
      signedPreKey,
      kemPreKey: decodeBase64(bundle.signedPreKey.kemPublicKey),
      signedPreKeySig: decodeBase64(bundle.signedPreKey.signature),
      signedPreKeyId: bundle.signedPreKey.keyId,
      ...(bundle.oneTimePreKey
        ? {
            oneTimePreKey: decodeBase64(bundle.oneTimePreKey.publicKey),
            oneTimePreKeyId: bundle.oneTimePreKey.keyId,
          }
        : {}),
    });

    const pendingPreKey: X3DHTransportData = {
      senderIdentityDHKey: encodeBase64(identityDHKey.publicKey),
      senderEphemeralKey: encodeBase64(x3dhResult.ephemeralPublicKey),
      kemCiphertext: encodeBase64(x3dhResult.kemCiphertext),
      usedSignedPreKeyId: x3dhResult.usedSignedPreKeyId,
      ...(x3dhResult.usedOneTimePreKeyId !== undefined
        ? { usedOneTimePreKeyId: x3dhResult.usedOneTimePreKeyId }
        : {}),
    };

    session = await initRatchetAsInitiator(x3dhResult.sharedSecret, signedPreKey, device.deviceId, {
      associatedData: x3dhResult.associatedData,
      remoteIdentityDHKey: pinnedDHKey,
      handshakeEphemeralKey: x3dhResult.ephemeralPublicKey,
      pendingPreKey,
    });
  }

  const encrypted = await ratchetEncrypt(session, plaintext);
  return {
    state: { ...state, sessions: [encrypted.session, ...olderSessions] },
    // Keep attaching the handshake until the other side replies, so losing
    // or reordering the first message doesn't break the session.
    payload: envelopeToTransport(encrypted.envelope, encrypted.session.pendingPreKey ?? undefined),
  };
}

async function createResponderSession(
  handshake: X3DHTransportData,
  senderIdentityDHKey: Uint8Array,
  senderEphemeralKey: Uint8Array,
  senderDeviceId: number,
) {
  const identityKeys = await sessionStore.getIdentityKeys();
  if (!identityKeys) {
    throw new DecryptionError("failed", "Identity keys are not available on this device.");
  }

  const signedPreKey = await sessionStore.getSignedPreKey(handshake.usedSignedPreKeyId);
  if (!signedPreKey?.kemKeyPair) {
    throw new DecryptionError("failed", "Signed pre-key is unavailable for this message.");
  }

  let oneTimePreKeyPrivate: Uint8Array | null = null;
  if (handshake.usedOneTimePreKeyId !== undefined) {
    const oneTimePreKey = await sessionStore.getOneTimePreKey(handshake.usedOneTimePreKeyId);
    if (!oneTimePreKey) {
      throw new DecryptionError(
        "failed",
        "The one-time pre-key for this message was already used or is unknown.",
      );
    }
    oneTimePreKeyPrivate = oneTimePreKey.privateKey;
  }

  const sharedSecret = await respondX3DH(
    identityKeys.dhKeyPair.privateKey,
    signedPreKey.keyPair.privateKey,
    oneTimePreKeyPrivate,
    senderIdentityDHKey,
    senderEphemeralKey,
    signedPreKey.kemKeyPair.privateKey,
    decodeBase64(handshake.kemCiphertext),
  );

  return initRatchetAsResponder(sharedSecret, signedPreKey.keyPair, senderDeviceId, {
    associatedData: buildAssociatedData(senderIdentityDHKey, identityKeys.dhKeyPair.publicKey),
    remoteIdentityDHKey: senderIdentityDHKey,
    handshakeEphemeralKey: senderEphemeralKey,
  });
}

export type DecryptOutcome =
  | { ok: true; plaintext: string; sentAt: number | null }
  | { ok: false; error: unknown };

const isTemporary = (error: unknown) => error instanceof ApiError && !error.permanent;

// Different text is stored under this message's id: saving it would be
// refused, so decrypting it would change nothing.
const conflicting = (): DecryptOutcome => ({
  ok: false,
  error: new DecryptionError("failed", "Message does not match its record."),
});

interface DecryptWork {
  index: number;
  input: DecryptConversationMessageInput;
  digest: string;
  senderDeviceId: number;
  recipientPayload: RatchetRecipientPayload;
}

/** What one batch has done so far, all of it saved together at the end. */
interface DecryptBatch {
  ownDeviceId: number;
  trust: Awaited<ReturnType<typeof loadTrustContext>>;
  states: Map<number, DeviceSessions>;
  pins: Map<number, TrustedDevice>;
  consumedOneTimePreKeyIds: Set<number>;
  cached: Array<{ messageId: number; entry: CachedMessage }>;
}

/** Checks that need no keys. Throws what the message should show. */
function prepare(input: DecryptConversationMessageInput, ownDeviceId: number) {
  const { message, currentUserId, contactId } = input;
  const payload = parseStoredMessagePayload(message.content);
  if (!isRatchetMessagePayload(payload)) {
    throw new DecryptionError("not-encrypted", "Message is not an end-to-end encrypted payload.");
  }
  if (message.senderId !== currentUserId && message.senderId !== contactId) {
    throw new DecryptionError("failed", "Message sender is not part of this chat.");
  }

  const recipientPayload: unknown = payload.recipients[ownDeviceId];
  if (recipientPayload === undefined) {
    throw new DecryptionError(
      "not-for-device",
      payload.senderDeviceId === ownDeviceId
        ? "This sent message is only cached locally on the sending device."
        : "This message was not encrypted for the current device.",
    );
  }
  if (!isRatchetRecipientPayload(recipientPayload)) {
    throw new DecryptionError("failed", "Malformed ratchet message.");
  }
  return { senderDeviceId: payload.senderDeviceId, recipientPayload };
}

/**
 * Decrypts one message against the batch's state, which it advances only on
 * success. The caller holds the sender device's session lock.
 */
async function decryptInBatch(work: DecryptWork, batch: DecryptBatch) {
  const { message, currentUserId, contactId } = work.input;
  const { senderDeviceId, recipientPayload } = work;

  // Authenticate the sender against keys this browser stored, before
  // touching any session or pre-key state.
  let pin = batch.trust.pins.get(senderDeviceId);
  if (!pin && message.senderId === contactId && contactId !== currentUserId) {
    // First message from this contact's device. Our own other devices never
    // get this: the server could add one to read everything we send.
    const current = await deviceDirectory.including(contactId, senderDeviceId);
    await trustStore.trustOnFirstUse(
      contactId,
      // All of them: whichever device introduced the passkey must be seen
      // together with it.
      current.contact,
    );
    batch.trust = await loadTrustContext();
    pin = batch.trust.pins.get(senderDeviceId);
  }
  if (!pin && message.senderId === currentUserId) {
    // Our own device: accepted only if our passkey approved it.
    const current = await deviceDirectory.including(contactId, senderDeviceId);
    await trustStore.trustCertifiedOwnDevices(current.own);
    batch.trust = await loadTrustContext();
    pin = batch.trust.pins.get(senderDeviceId);
  }
  if (!pin || pin.userId !== message.senderId) {
    throw new DecryptionError("untrusted-sender", "The sending device is not trusted.");
  }
  const pinnedDHKey = decodeBase64(pin.identityDHKey);

  const envelope = transportToEnvelope(recipientPayload);
  const state = batch.states.get(senderDeviceId) ?? { sessions: [], usedHandshakes: [] };
  const boundSessions = state.sessions.filter((session) => isBoundTo(session, pinnedDHKey));
  const usedHandshakes = [...state.usedHandshakes];
  let candidates = boundSessions;
  let consumedOneTimePreKeyId: number | undefined;
  const handshake = recipientPayload.x3dh;

  if (handshake) {
    const senderIdentityDHKey = decodeBase64(handshake.senderIdentityDHKey);
    if (!equal(senderIdentityDHKey, pinnedDHKey)) {
      throw new DecryptionError(
        "untrusted-sender",
        "The sender's identity key does not match the verified key.",
      );
    }

    const senderEphemeralKey = decodeBase64(handshake.senderEphemeralKey);
    const ephemeralKey = encodeBase64(senderEphemeralKey);
    candidates = boundSessions.filter((session) =>
      equal(session.handshakeEphemeralKey, senderEphemeralKey),
    );

    if (candidates.length === 0) {
      // Without this, a handshake that used no one-time key could be
      // replayed later to bring an old message back as a new one.
      if (usedHandshakes.some((used) => used.ephemeralKey === ephemeralKey)) {
        throw new DecryptionError("failed", "Replayed handshake.");
      }
      // Spent earlier in this batch, but not deleted until it is saved.
      if (
        handshake.usedOneTimePreKeyId !== undefined &&
        batch.consumedOneTimePreKeyIds.has(handshake.usedOneTimePreKeyId)
      ) {
        throw new DecryptionError(
          "failed",
          "The one-time pre-key for this message was already used or is unknown.",
        );
      }
      candidates = [
        await createResponderSession(
          handshake,
          senderIdentityDHKey,
          senderEphemeralKey,
          senderDeviceId,
        ),
      ];
      usedHandshakes.push({
        ephemeralKey,
        signedPreKeyId: handshake.usedSignedPreKeyId,
      });
      consumedOneTimePreKeyId = handshake.usedOneTimePreKeyId;
    }
  }

  let decrypted: Awaited<ReturnType<typeof ratchetDecrypt>> | undefined;
  let usedSession: RatchetSession | undefined;
  for (const candidate of candidates) {
    try {
      decrypted = await ratchetDecrypt(candidate, envelope);
      usedSession = candidate;
      break;
    } catch {
      // Wrong session, or not authentic. Nothing changed; try the next.
    }
  }
  if (!decrypted) {
    throw new DecryptionError("failed", "No session with this device can decrypt the message.");
  }

  let opened: ReturnType<typeof openEnvelope>;
  try {
    opened = openEnvelope(decrypted.plaintext, message);
  } catch {
    throw new DecryptionError(
      "failed",
      "Message is malformed, or was written for a different chat.",
    );
  }

  // Any message on this session proves the other side has it. Sending on it
  // from now on makes both sides settle on the same session.
  decrypted.session.pendingPreKey = null;
  batch.states.set(senderDeviceId, {
    sessions: [decrypted.session, ...boundSessions.filter((session) => session !== usedSession)],
    usedHandshakes,
  });
  batch.pins.set(senderDeviceId, pin);
  if (consumedOneTimePreKeyId !== undefined) {
    batch.consumedOneTimePreKeyIds.add(consumedOneTimePreKeyId);
  }
  batch.cached.push({
    messageId: message.id,
    entry: { plaintext: opened.body, sentAt: opened.sentAt, digest: work.digest },
  });
  return { plaintext: opened.body, sentAt: opened.sentAt };
}

/**
 * Text stored for exactly this message, "conflict" if different text is stored
 * under its id, or undefined if there is none.
 */
async function readCache(
  work: Array<{ input: DecryptConversationMessageInput; digest: string }>,
  ownDeviceId: number,
) {
  const records = await sessionStore.getCachedRecords(
    work.map(({ input }) => input.message.id),
    ownDeviceId,
  );
  return Promise.all(
    work.map(async ({ input, digest }): Promise<DecryptOutcome | "conflict" | undefined> => {
      const record = records.get(input.message.id);
      if (!record) {
        return undefined;
      }
      const found =
        record.digest === undefined
          ? await sessionStore.bindCachedMessage(input.message.id, ownDeviceId, digest)
          : record.digest === digest
            ? { plaintext: record.plaintext, sentAt: record.sentAt }
            : null;
      return found ? { ok: true, ...found } : "conflict";
    }),
  );
}

/** Resolves only text already bound to these exact messages on this device. */
export async function readCachedConversationMessages(inputs: DecryptConversationMessageInput[]) {
  if (!inputs.length) return [];
  const ownDeviceId = await getOwnDeviceId();
  const records = await sessionStore.getCachedRecords(
    inputs.map(({ message }) => message.id),
    ownDeviceId,
  );
  return inputs.map(({ message, currentUserId, contactId }) => {
    const isOurs = message.senderId === currentUserId && message.recipientId === contactId;
    const isTheirs = message.senderId === contactId && message.recipientId === currentUserId;
    if (!isOurs && !isTheirs) return undefined;
    const record = records.get(message.id);
    if (!record?.digest || record.digest !== messageDigest(message)) return undefined;
    return { ok: true as const, plaintext: record.plaintext, sentAt: record.sentAt };
  });
}

/**
 * Decrypts several messages with one read of trust and sessions per sender
 * device, and one transaction to save them all. Messages from one device must
 * be given in the order they were sent.
 */
async function decryptBatch(
  work: DecryptWork[],
  ownDeviceId: number,
  stopAtTemporaryFailure: boolean,
) {
  const outcomes = new Map<number, DecryptOutcome>();
  const senders = [...new Set(work.map((item) => item.senderDeviceId))];
  const saved = await withSessionLocks(senders, async () => {
    // Another tab may have read some of these while this waited for the lock.
    const fresh = await readCache(work, ownDeviceId);
    const todo = work.filter((item, i) => {
      const found = fresh[i];
      if (found) outcomes.set(item.index, found === "conflict" ? conflicting() : found);
      return !found;
    });
    if (todo.length === 0) {
      return true;
    }

    const batch: DecryptBatch = {
      ownDeviceId,
      trust: await loadTrustContext(),
      states: await sessionStore.getManyDeviceSessions([
        ...new Set(todo.map((item) => item.senderDeviceId)),
      ]),
      pins: new Map(),
      consumedOneTimePreKeyIds: new Set(),
      cached: [],
    };
    const opened = new Map<number, { digest: string; outcome: DecryptOutcome }>();
    for (const item of todo) {
      const earlier = opened.get(item.input.message.id);
      if (earlier?.digest === item.digest) {
        // The same message twice: its keys are spent, its text is not.
        outcomes.set(item.index, earlier.outcome);
        continue;
      }
      try {
        const outcome = { ok: true as const, ...(await decryptInBatch(item, batch)) };
        outcomes.set(item.index, outcome);
        opened.set(item.input.message.id, { digest: item.digest, outcome });
      } catch (error) {
        outcomes.set(item.index, { ok: false, error });
        if (stopAtTemporaryFailure && isTemporary(error)) {
          break;
        }
      }
    }

    if (batch.cached.length === 0) {
      return true;
    }
    try {
      await sessionStore.commitDecryptions({
        ownDeviceId,
        states: new Map([...batch.states].filter(([id]) => batch.pins.has(id))),
        cached: batch.cached,
        consumedOneTimePreKeyIds: [...batch.consumedOneTimePreKeyIds],
        pins: [...batch.pins.values()],
      });
    } catch {
      return false;
    }
    if (batch.consumedOneTimePreKeyIds.size > 0) {
      refillOneTimePreKeysIfNeeded(ownDeviceId).catch(() => undefined);
    }
    return true;
  });
  return { saved, outcomes };
}

export interface DecryptOptions {
  /** Leave the rest once one fails for a reason that may pass, as sync must. */
  stopAtTemporaryFailure?: boolean;
}

/**
 * Decrypts messages, oldest first. An outcome is missing only for messages
 * left after a temporary failure with `stopAtTemporaryFailure`.
 */
export async function decryptConversationMessages(
  inputs: DecryptConversationMessageInput[],
  { stopAtTemporaryFailure = false }: DecryptOptions = {},
) {
  const outcomes: Array<DecryptOutcome | undefined> = Array.from({ length: inputs.length });
  const inChat: DecryptConversationMessageInput[] = [];
  const indices: number[] = [];
  inputs.forEach((input, index) => {
    const { message, currentUserId, contactId } = input;
    const isOurs = message.senderId === currentUserId && message.recipientId === contactId;
    const isTheirs = message.senderId === contactId && message.recipientId === currentUserId;
    if (isOurs || isTheirs) {
      inChat.push(input);
      indices.push(index);
    } else {
      outcomes[index] = {
        ok: false,
        error: new DecryptionError("failed", "Message is not part of this chat."),
      };
    }
  });
  if (inChat.length === 0) {
    return outcomes;
  }

  const ownDeviceId = await getOwnDeviceId();
  // Each message's digest is hashed once: it covers the whole payload.
  const all = inChat.map((input, i) => ({
    index: indices[i],
    input,
    digest: messageDigest(input.message),
  }));
  const cached = await readCache(all, ownDeviceId);

  const work: DecryptWork[] = [];
  all.forEach((item, i) => {
    const found = cached[i];
    if (found && found !== "conflict") {
      outcomes[item.index] = found;
      return;
    }
    // Anything that isn't a well-formed ratchet message is rejected rather
    // than displayed: the server must not be able to inject plaintext.
    let prepared: ReturnType<typeof prepare>;
    try {
      prepared = prepare(item.input, ownDeviceId);
    } catch (error) {
      outcomes[item.index] = { ok: false, error };
      return;
    }
    if (found === "conflict") {
      outcomes[item.index] = conflicting();
    } else {
      work.push({ ...item, ...prepared });
    }
  });
  if (work.length === 0) {
    return outcomes;
  }

  const result = await decryptBatch(work, ownDeviceId, stopAtTemporaryFailure);
  if (result.saved) {
    for (const [index, outcome] of result.outcomes) outcomes[index] = outcome;
    return outcomes;
  }

  // Refused as a whole: a pin changed meanwhile, or a record conflicted.
  // Nothing was saved, so each message is tried again by itself.
  for (const item of work) {
    const alone = await decryptBatch([item], ownDeviceId, stopAtTemporaryFailure);
    const outcome = alone.saved
      ? alone.outcomes.get(item.index)
      : { ok: false as const, error: new DecryptionError("failed", "The change was refused.") };
    outcomes[item.index] = outcome;
    if (stopAtTemporaryFailure && outcome && !outcome.ok && isTemporary(outcome.error)) {
      break;
    }
  }
  return outcomes;
}

export function generateOneTimePreKeyBatch(count = OPK_BATCH_SIZE) {
  return Array.from({ length: count }, () => ({
    id: generateKeyId(),
    keyPair: generateX25519KeyPair(),
  }));
}

export function signSignedPreKey(
  signingPrivateKey: Uint8Array,
  identityDHPublicKey: Uint8Array,
  signedPreKeyPublicKey: Uint8Array,
  kemPublicKey: Uint8Array,
) {
  return ed25519Sign(
    signingPrivateKey,
    signedPreKeySignatureMessage(identityDHPublicKey, signedPreKeyPublicKey, kemPublicKey),
  );
}

export async function refillOneTimePreKeysIfNeeded(deviceId: number, knownCount?: number) {
  const existingCount = knownCount ?? (await sessionStore.countOneTimePreKeys());
  if (existingCount >= OPK_REFILL_THRESHOLD) {
    return;
  }

  const batch = generateOneTimePreKeyBatch();
  // Save private halves first: if the upload then fails we only hold a few
  // unused keys, rather than the server advertising keys we can't use.
  await sessionStore.saveOneTimePreKeys(batch);
  await api().addOneTimePreKeys(
    deviceId,
    batch.map((key) => ({
      keyId: key.id,
      publicKey: encodeBase64(key.keyPair.publicKey),
    })),
  );
}

type PublishedSignedPreKey = NonNullable<DeviceStateResponse["activeSignedPreKey"]>;

/** Whether what the server is handing out is current and usable by us. */
function isPublishedPreKeyHealthy(
  published: PublishedSignedPreKey | null | undefined,
  localActive: {
    id: number;
    keyPair: KeyPair;
    kemKeyPair: KeyPair | null;
  } | null,
  identityKeys: { signingKeyPair: KeyPair; dhKeyPair: KeyPair },
) {
  if (!published || !localActive?.kemKeyPair || published.keyId !== localActive.id) {
    return false;
  }

  const age = Date.now() - new Date(published.createdAt).getTime();
  if (!Number.isFinite(age) || age >= SIGNED_PREKEY_MAX_AGE_MS) {
    return false;
  }

  try {
    const publicKey = decodeBase64(published.publicKey);
    return (
      equal(publicKey, localActive.keyPair.publicKey) &&
      equal(decodeBase64(published.kemPublicKey), localActive.kemKeyPair.publicKey) &&
      verifySignedPreKey(
        identityKeys.signingKeyPair.publicKey,
        identityKeys.dhKeyPair.publicKey,
        publicKey,
        decodeBase64(published.kemPublicKey),
        decodeBase64(published.signature),
      )
    );
  } catch {
    return false;
  }
}

/**
 * Repairs this device's published keys. Judged by what the server publishes,
 * not by local records, which can be ahead of it after a failed upload.
 */
export async function maintainDeviceKeys(deviceId: number) {
  await withLock("chat-key-maintenance", async () => {
    const state = await api().getDeviceState(deviceId);

    await rotateSignedPreKeyIfNeeded(deviceId, state.activeSignedPreKey);
    await sessionStore.pruneInactiveSignedPreKeys(SIGNED_PREKEY_GRACE_MS);

    const localCount = await sessionStore.countOneTimePreKeys();
    await refillOneTimePreKeysIfNeeded(deviceId, Math.min(localCount, state.oneTimePreKeyCount));
  });
}

async function rotateSignedPreKeyIfNeeded(
  deviceId: number,
  published: PublishedSignedPreKey | null | undefined,
) {
  const localActive = await sessionStore.getActiveSignedPreKey();
  const identityKeys = await sessionStore.getIdentityKeys();
  if (!identityKeys) {
    throw new Error("Identity signing key is not available.");
  }

  if (isPublishedPreKeyHealthy(published, localActive, identityKeys)) {
    return;
  }

  const nextSignedPreKeyId = generateKeyId();
  const nextSignedPreKey = generateX25519KeyPair();
  const nextKemKeyPair = generateKemKeyPair();
  const signature = signSignedPreKey(
    identityKeys.signingKeyPair.privateKey,
    identityKeys.dhKeyPair.publicKey,
    nextSignedPreKey.publicKey,
    nextKemKeyPair.publicKey,
  );

  // Store the private key before publishing, so nobody can start a
  // handshake against a pre-key we don't have.
  await sessionStore.saveSignedPreKey(
    nextSignedPreKeyId,
    nextSignedPreKey,
    nextKemKeyPair,
    signature,
    { isActive: false },
  );

  await api().rotateSignedPreKey(deviceId, {
    keyId: nextSignedPreKeyId,
    publicKey: encodeBase64(nextSignedPreKey.publicKey),
    kemPublicKey: encodeBase64(nextKemKeyPair.publicKey),
    signature: encodeBase64(signature),
  });

  if (localActive) {
    await sessionStore.markSignedPreKeyInactive(localActive.id);
  }
  await sessionStore.saveSignedPreKey(
    nextSignedPreKeyId,
    nextSignedPreKey,
    nextKemKeyPair,
    signature,
    { isActive: true },
  );
}

export async function decryptConversationMessage(input: DecryptConversationMessageInput) {
  const [outcome] = await decryptConversationMessages([input]);
  if (!outcome?.ok) {
    throw outcome?.error ?? new DecryptionError("failed", "Could not decrypt message.");
  }
  return { plaintext: outcome.plaintext, sentAt: outcome.sentAt };
}

/**
 * Picks which devices a message goes to, using a fresh device list. Throws an
 * explanation the user can act on when the contact can't be reached.
 */
export async function resolveMessageTargets(contact: { id: number; username: string | null }) {
  const current = await deviceDirectory.get(contact.id);

  const name = contact.username ?? "This person";
  const capable = current.contact.filter((device) => deviceKeys(device));
  if (capable.length === 0) {
    throw new Error(
      `${name} hasn't set up a device yet. They need to log in and finish device setup before you can message them.`,
    );
  }

  await trustStore.trustOnFirstUse(contact.id, capable);
  await trustStore.trustCertifiedOwnDevices(current.own);
  const trust = await loadTrustContext();
  // Judged once per device: judging can mean checking a passkey signature.
  const own = current.own.filter((device) => device.id !== trust.ownDeviceId);
  const judged = [...capable, ...own].map((device) => ({
    device,
    state: trustStateFor(device, trust),
  }));
  const usablePin = ({ device, state }: (typeof judged)[number]) =>
    isUsable(state) ? trust.pins.get(device.id) : undefined;
  const theirs = judged.slice(0, capable.length);

  // A replaced key is never skipped quietly: the message would look sent.
  if (theirs.some(({ state }) => state === "changed") || !theirs.some(usablePin)) {
    throw new Error(
      `${name}'s security keys changed. Open "Security" at the top of the chat to review them.`,
    );
  }

  return judged.map(usablePin).filter((pin) => pin !== undefined);
}

let lastCreatedAt = 0;

/** Never the same twice, because the outbox is sent in this order. */
function nextCreatedAt() {
  lastCreatedAt = Math.max(Date.now(), lastCreatedAt + 1);
  return lastCreatedAt;
}

/**
 * Encrypts a message and stores it in the outbox. Once this returns, the
 * message survives a crash, and resending it resends the same ciphertext.
 */
export async function queueMessage(
  contact: { id: number; username: string | null },
  currentUserId: number,
  body: string,
  id = globalThis.crypto.randomUUID(),
) {
  const senderDeviceId = await getOwnDeviceId();
  const targets = await resolveMessageTargets(contact);
  const createdAt = nextCreatedAt();
  const plaintext = sealEnvelope({
    id,
    from: currentUserId,
    to: contact.id,
    sentAt: createdAt,
    body,
  });

  return withSessionLocks(
    targets.map((device) => device.deviceId),
    async () => {
      const [identityKeys, sessions] = await Promise.all([
        sessionStore.getIdentityKeys(),
        sessionStore
          .getManyDeviceSessions(targets.map((device) => device.deviceId))
          .catch(() => undefined),
      ]);
      if (!identityKeys) throw new Error("Identity keys are unavailable on this device.");
      const results = await Promise.allSettled(
        targets.map(async (device) =>
          encryptForTrustedDevice(
            device,
            plaintext,
            identityKeys.dhKeyPair,
            sessions?.get(device.deviceId) ??
              (await sessionStore.getDeviceSessions(device.deviceId)),
          ),
        ),
      );
      const recipients: Record<number, RatchetRecipientPayload> = {};
      const states: Array<{ remoteDeviceId: number; state: DeviceSessions }> = [];
      let delivered = false;
      let firstError: unknown;
      results.forEach((result, index) => {
        const { deviceId, userId } = targets[index];
        if (result.status === "fulfilled") {
          recipients[deviceId] = result.value.payload;
          states.push({ remoteDeviceId: deviceId, state: result.value.state });
          delivered ||= userId === contact.id;
        } else {
          firstError ??= result.reason;
        }
      });
      if (!delivered) {
        throw firstError instanceof Error
          ? firstError
          : new Error("Could not encrypt for any device.");
      }

      const payload = { v: 2 as const, senderDeviceId, recipients };
      const record: OutboxRecord = {
        id,
        createdAt,
        plaintext: body,
        digest: messageDigest({
          senderId: currentUserId,
          recipientId: contact.id,
          content: JSON.stringify(payload),
        }),
        input: {
          clientMessageId: id,
          senderDeviceId,
          receiverId: contact.id,
          payload,
        },
      };
      await sessionStore.commitEncryption(states, record);
      return record;
    },
  );
}

export interface OutboxResult {
  sent: Array<{ record: OutboxRecord; message: Message }>;
  /** Refused by the server, so removed. */
  rejected: Array<{ record: OutboxRecord; reason: string }>;
}

/**
 * Sends everything waiting, oldest first. Resending is safe: the server stores
 * each client message id once. Stops at the first temporary failure.
 */
export async function flushOutbox(
  onSending?: (clientMessageId: string) => void,
  onSent?: (entry: OutboxResult["sent"][number]) => void,
  onUnsent?: (clientMessageId: string) => void,
) {
  return withLock("chat-outbox", async () => {
    const result: OutboxResult = { sent: [], rejected: [] };
    const transport = api();
    const records = await sessionStore.listOutbox();
    const encoder = new TextEncoder();
    // A batch marks optimistic echoes before the request. Only confirmed
    // deliveries keep that marker after a reply, rejection or fallback.
    const provisional = new Set<string>();
    function markSending(clientMessageId: string) {
      provisional.add(clientMessageId);
      onSending?.(clientMessageId);
    }
    function clearUnsent() {
      for (const clientMessageId of provisional) onUnsent?.(clientMessageId);
      provisional.clear();
    }
    let offset = 0;
    try {
      while (offset < records.length) {
        const batch = [records[offset]];
        if (transport.sendMessages && offset + 1 < records.length) {
          let size = encoder.encode(JSON.stringify(batch[0].input)).length;
          while (batch.length < SEND_BATCH_LIMIT && offset + batch.length < records.length) {
            const next = records[offset + batch.length];
            const nextSize = encoder.encode(JSON.stringify(next.input)).length;
            if (size + nextSize > SEND_BATCH_BYTES) break;
            batch.push(next);
            size += nextSize;
          }
        }
        let replies: SendMessageResult[];
        if (batch.length > 1 && transport.sendMessages) {
          for (const record of batch) markSending(record.id);
          try {
            replies = await transport.sendMessages(batch.map(({ input }) => input));
          } catch (error) {
            // A client can briefly outlive the backend deployment it was built
            // for. Never discard a batch after a request-level rejection.
            if (error instanceof ApiError && error.permanent) {
              clearUnsent();
              const count = await sendOneAtATime(batch);
              if (count !== batch.length) break;
              offset += count;
              continue;
            }
            break;
          }
          if (replies.length !== batch.length) break;
        } else {
          const count = await sendOneAtATime(batch);
          if (count !== batch.length) break;
          offset += count;
          continue;
        }

        let completed = 0;
        for (let index = 0; index < batch.length; index++) {
          if (!(await finish(batch[index], replies[index]))) break;
          completed += 1;
        }
        if (completed !== batch.length) break;
        offset += completed;
      }
    } finally {
      clearUnsent();
    }

    async function finish(record: OutboxRecord, reply: SendMessageResult) {
      if ("message" in reply) {
        const { message } = reply;
        if (
          message.clientMessageId !== record.id ||
          message.recipientId !== record.input.receiverId
        )
          return false;
        try {
          await sessionStore.completeOutbox(record, record.input.senderDeviceId, message.id);
          result.sent.push({ record, message });
          provisional.delete(record.id);
          onSent?.({ record, message });
        } catch {
          return false;
        }
      } else {
        if (!new ApiError(reply.status, reply.error).permanent) return false;
        await reject(record, reply.error);
      }
      return true;
    }

    async function reject(record: OutboxRecord, reason: string) {
      deviceDirectory.forget(record.input.receiverId);
      await sessionStore.removeFromOutbox(record.id);
      result.rejected.push({ record, reason });
    }

    async function sendOneAtATime(batch: OutboxRecord[]) {
      let completed = 0;
      for (const record of batch) {
        markSending(record.id);
        let reply: SendMessageResult;
        try {
          reply = { message: await transport.sendMessage(record.input) };
        } catch (error) {
          if (!(error instanceof ApiError) || !error.permanent) break;
          await reject(record, error.message);
          completed += 1;
          continue;
        }
        if (!(await finish(record, reply))) break;
        completed += 1;
      }
      return completed;
    }
    return result;
  });
}

export interface SyncOptions {
  /**
   * Where the caller got to. Each tab has its own place: the stored one is
   * shared, and another tab moves it past messages this one hasn't seen.
   */
  after?: number;
  /** Whether to look again a little further back, for ids that came late. */
  overlap?: boolean;
  onMessage?: (message: Message, outcome: DecryptOutcome | undefined) => void;
}

/**
 * Decrypts everything that arrived since last time, oldest first and across
 * all chats. Doing this in order, rather than when a chat happens to be
 * opened, means keys are never skipped over and left to expire.
 */
export async function syncMessages(
  currentUserId: number,
  { after, overlap = true, onMessage }: SyncOptions = {},
) {
  return withLock("chat-sync", async () => {
    const stored = await cryptoStore.getSyncCursor();
    const start = Math.min(after ?? stored, stored);
    // A tab that is only starting shows nothing yet, and this device has kept
    // what it sent. Later, another tab of it may have sent something.
    const exceptDevice = after === undefined ? await getOwnDeviceId() : undefined;
    const fresh: Message[] = [];
    let cursor = overlap ? Math.max(0, start - SYNC_OVERLAP) : start;
    let reached = start;

    for (;;) {
      const before = cursor;
      const page = await api().syncMessages(cursor, exceptDevice);

      const outcomes = await decryptConversationMessages(
        page.messages.map((message) => ({
          message,
          currentUserId,
          contactId: message.senderId === currentUserId ? message.recipientId : message.senderId,
        })),
        { stopAtTemporaryFailure: true },
      );
      for (const [index, message] of page.messages.entries()) {
        const outcome = outcomes[index];
        // A failure to reach the server says nothing about this message,
        // so don't move past it.
        if (outcome && !outcome.ok && isTemporary(outcome.error)) {
          throw outcome.error;
        }
        onMessage?.(message, outcome);
        if (message.id > start) {
          fresh.push(message);
        }
        cursor = Math.max(cursor, message.id);
      }
      cursor = Math.max(cursor, page.cursor);
      reached = Math.max(reached, cursor);
      if (reached > stored) {
        await cryptoStore.saveSyncCursor(reached);
      }
      if (page.done || cursor === before) {
        return { fresh, cursor: reached };
      }
    }
  });
}
