"use client";

import {
  fetchKeyBundleAction,
  getChatDevicesAction,
  getCurrentDeviceStateAction,
  refillOneTimePreKeysAction,
  rotateSignedPreKeyAction,
} from "@/actions";
import { cryptoStore } from "@/lib/crypto-store";
import type { Message } from "@/lib/db/schema";
import type { PublicDeviceInfo, SafeUserWithDevices } from "@/lib/safe-user";
import { decodeBase64, encodeBase64 } from "../encoding";
import {
  initRatchetAsInitiator,
  initRatchetAsResponder,
  type RatchetSession,
  ratchetDecrypt,
  ratchetEncrypt,
} from "./double-ratchet";
import {
  ed25519Sign,
  equal,
  generateKemKeyPair,
  generateX25519KeyPair,
  type KeyPair,
} from "./primitives";
import { sessionStore } from "./session-store";
import {
  deviceKeys,
  isUsable,
  loadTrustContext,
  type TrustedDevice,
  trustStateFor,
  trustStore,
} from "./trust-store";
import {
  envelopeToTransport,
  isRatchetMessagePayload,
  isRatchetRecipientPayload,
  parseStoredMessagePayload,
  type RatchetRecipientPayload,
  transportToEnvelope,
  type X3DHTransportData,
} from "./wire-format";
import {
  buildAssociatedData,
  initiateX3DH,
  respondX3DH,
  signedPreKeySignatureMessage,
  verifySignedPreKey,
} from "./x3dh";

const OPK_REFILL_THRESHOLD = 5;
const OPK_BATCH_SIZE = 20;
const SIGNED_PREKEY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a retired signed pre-key stays usable for in-flight handshakes. */
const SIGNED_PREKEY_GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const fallbackLocks = new Map<string, Promise<void>>();

export type DecryptionFailureReason =
  | "untrusted-sender"
  | "not-encrypted"
  | "not-for-device"
  | "failed";

export class DecryptionError extends Error {
  constructor(
    readonly reason: DecryptionFailureReason,
    message: string,
  ) {
    super(message);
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
  contact: SafeUserWithDevices;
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
export async function withSessionLock<T>(
  remoteDeviceId: number,
  task: () => Promise<T>,
): Promise<T> {
  return withLock(`chat-ratchet-session:${remoteDeviceId}`, task);
}

async function withLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) {
    return locks.request(name, task) as Promise<T>;
  }

  const previous = (fallbackLocks.get(name) ?? Promise.resolve()).catch(
    () => undefined,
  );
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

/**
 * Encrypts for one device whose keys this browser has stored. The server's
 * key bundle is used only if its identity keys match the pinned ones.
 */
export async function encryptForTrustedDevice(
  device: TrustedDevice,
  plaintext: Uint8Array,
): Promise<RatchetRecipientPayload> {
  return withSessionLock(device.deviceId, async () => {
    const identityKeys = await sessionStore.getIdentityKeys();
    if (!identityKeys) {
      throw new Error("Identity keys are unavailable on this device.");
    }

    const pinnedDHKey = decodeBase64(device.identityDHKey);
    const pinnedSigningKey = decodeBase64(device.identitySigningKey);

    const state = await sessionStore.getDeviceSessions(device.deviceId);
    const boundSessions = state.sessions.filter((candidate) =>
      isBoundTo(candidate, pinnedDHKey),
    );
    let session = boundSessions.at(0);
    const olderSessions = boundSessions.slice(1);

    if (!session) {
      const bundleResult = await fetchKeyBundleAction(device.deviceId);
      if (!bundleResult.success || !bundleResult.bundle) {
        throw new Error(
          bundleResult.error ?? "Failed to fetch recipient bundle.",
        );
      }

      const bundle = bundleResult.bundle;
      const bundleSigningKey = decodeBase64(bundle.identitySigningKey);
      const bundleDHKey = decodeBase64(bundle.identityDHKey);
      if (
        !equal(bundleSigningKey, pinnedSigningKey) ||
        !equal(bundleDHKey, pinnedDHKey)
      ) {
        throw new Error(
          "The server returned identity keys that don't match the ones stored for this contact.",
        );
      }

      const signedPreKey = decodeBase64(bundle.signedPreKey.publicKey);
      const x3dhResult = initiateX3DH(identityKeys.dhKeyPair, {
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
        senderIdentityDHKey: encodeBase64(identityKeys.dhKeyPair.publicKey),
        senderEphemeralKey: encodeBase64(x3dhResult.ephemeralPublicKey),
        kemCiphertext: encodeBase64(x3dhResult.kemCiphertext),
        usedSignedPreKeyId: x3dhResult.usedSignedPreKeyId,
        ...(x3dhResult.usedOneTimePreKeyId !== undefined
          ? { usedOneTimePreKeyId: x3dhResult.usedOneTimePreKeyId }
          : {}),
      };

      session = initRatchetAsInitiator(
        x3dhResult.sharedSecret,
        signedPreKey,
        device.deviceId,
        {
          associatedData: x3dhResult.associatedData,
          remoteIdentityDHKey: pinnedDHKey,
          handshakeEphemeralKey: x3dhResult.ephemeralPublicKey,
          pendingPreKey,
        },
      );
    }

    const encrypted = await ratchetEncrypt(session, plaintext);
    await sessionStore.saveDeviceSessions(device.deviceId, {
      ...state,
      sessions: [encrypted.session, ...olderSessions],
    });

    // Keep attaching the handshake until the other side replies, so losing
    // or reordering the first message doesn't break the session.
    return envelopeToTransport(
      encrypted.envelope,
      encrypted.session.pendingPreKey ?? undefined,
    );
  });
}

async function createResponderSession(
  handshake: X3DHTransportData,
  senderIdentityDHKey: Uint8Array,
  senderEphemeralKey: Uint8Array,
  senderDeviceId: number,
) {
  const identityKeys = await sessionStore.getIdentityKeys();
  if (!identityKeys) {
    throw new DecryptionError(
      "failed",
      "Identity keys are not available on this device.",
    );
  }

  const signedPreKey = await sessionStore.getSignedPreKey(
    handshake.usedSignedPreKeyId,
  );
  if (!signedPreKey?.kemKeyPair) {
    throw new DecryptionError(
      "failed",
      "Signed pre-key is unavailable for this message.",
    );
  }

  let oneTimePreKeyPrivate: Uint8Array | null = null;
  if (handshake.usedOneTimePreKeyId !== undefined) {
    const oneTimePreKey = await sessionStore.getOneTimePreKey(
      handshake.usedOneTimePreKeyId,
    );
    if (!oneTimePreKey) {
      throw new DecryptionError(
        "failed",
        "The one-time pre-key for this message was already used or is unknown.",
      );
    }
    oneTimePreKeyPrivate = oneTimePreKey.privateKey;
  }

  const sharedSecret = respondX3DH(
    identityKeys.dhKeyPair.privateKey,
    signedPreKey.keyPair.privateKey,
    oneTimePreKeyPrivate,
    senderIdentityDHKey,
    senderEphemeralKey,
    signedPreKey.kemKeyPair.privateKey,
    decodeBase64(handshake.kemCiphertext),
  );

  return initRatchetAsResponder(
    sharedSecret,
    signedPreKey.keyPair,
    senderDeviceId,
    {
      associatedData: buildAssociatedData(
        senderIdentityDHKey,
        identityKeys.dhKeyPair.publicKey,
      ),
      remoteIdentityDHKey: senderIdentityDHKey,
      handshakeEphemeralKey: senderEphemeralKey,
    },
  );
}

async function decryptRatchetConversationMessage(
  input: DecryptConversationMessageInput,
  ownDeviceId: number,
) {
  const { message, currentUserId, contact } = input;
  const payload = parseStoredMessagePayload(message.content);
  if (!isRatchetMessagePayload(payload)) {
    throw new DecryptionError(
      "not-encrypted",
      "Message is not an end-to-end encrypted payload.",
    );
  }

  if (message.senderId !== currentUserId && message.senderId !== contact.id) {
    throw new DecryptionError(
      "failed",
      "Message sender is not part of this chat.",
    );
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

  const senderDeviceId = payload.senderDeviceId;

  const plaintext = await withSessionLock(senderDeviceId, async () => {
    const cached = await sessionStore.getCachedPlaintext(
      message.id,
      ownDeviceId,
    );
    if (cached !== null) {
      return cached;
    }

    // Authenticate the sender against keys this browser stored, before
    // touching any session or pre-key state.
    let pin = (await loadTrustContext()).pins.get(senderDeviceId);
    if (
      !pin &&
      message.senderId === contact.id &&
      contact.id !== currentUserId
    ) {
      // First message from this contact's device. Our own other devices never
      // get this: the server could add one to read everything we send.
      const current = await getChatDevicesAction(contact.id);
      await trustStore.trustOnFirstUse(
        contact.id,
        // All of them: whichever device introduced the passkey must be seen
        // together with it.
        current?.contact ?? [],
      );
      pin = (await loadTrustContext()).pins.get(senderDeviceId);
    }
    if (!pin && message.senderId === currentUserId) {
      // Our own device: accepted only if our passkey approved it.
      const current = await getChatDevicesAction(contact.id);
      await trustStore.trustCertifiedOwnDevices(current?.own ?? []);
      pin = (await loadTrustContext()).pins.get(senderDeviceId);
    }
    if (!pin || pin.userId !== message.senderId) {
      throw new DecryptionError(
        "untrusted-sender",
        "The sending device is not trusted.",
      );
    }
    const pinnedDHKey = decodeBase64(pin.identityDHKey);

    const envelope = transportToEnvelope(recipientPayload);
    const state = await sessionStore.getDeviceSessions(senderDeviceId);
    const boundSessions = state.sessions.filter((session) =>
      isBoundTo(session, pinnedDHKey),
    );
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
        // Wrong session, or not authentic. Nothing was saved; try the next.
      }
    }
    if (!decrypted) {
      throw new DecryptionError(
        "failed",
        "No session with this device can decrypt the message.",
      );
    }

    let text: string;
    try {
      text = decoder.decode(decrypted.plaintext);
    } catch {
      throw new DecryptionError("failed", "Message is not valid UTF-8.");
    }

    // Any message on this session proves the other side has it. Sending on it
    // from now on makes both sides settle on the same session.
    decrypted.session.pendingPreKey = null;
    await sessionStore.commitDecryption({
      remoteDeviceId: senderDeviceId,
      ownDeviceId,
      messageId: message.id,
      plaintext: text,
      state: {
        sessions: [
          decrypted.session,
          ...boundSessions.filter((session) => session !== usedSession),
        ],
        usedHandshakes,
      },
      consumedOneTimePreKeyId,
    });
    return text;
  });

  refillOneTimePreKeysIfNeeded(ownDeviceId).catch(() => undefined);
  return plaintext;
}

export function generateOneTimePreKeyBatch(
  count = OPK_BATCH_SIZE,
): Array<{ id: number; keyPair: KeyPair }> {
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
    signedPreKeySignatureMessage(
      identityDHPublicKey,
      signedPreKeyPublicKey,
      kemPublicKey,
    ),
  );
}

export async function cachePlaintextForMessage(
  messageId: number,
  plaintext: string,
) {
  const ownDeviceId = await getOwnDeviceId();
  await sessionStore.cachePlaintext(messageId, ownDeviceId, plaintext);
}

export async function refillOneTimePreKeysIfNeeded(
  deviceId: number,
  knownCount?: number,
) {
  const existingCount =
    knownCount ?? (await sessionStore.countOneTimePreKeys());
  if (existingCount >= OPK_REFILL_THRESHOLD) {
    return;
  }

  const batch = generateOneTimePreKeyBatch();
  // Save private halves first: if the upload then fails we only hold a few
  // unused keys, rather than the server advertising keys we can't use.
  await sessionStore.saveOneTimePreKeys(batch);
  const result = await refillOneTimePreKeysAction(
    deviceId,
    batch.map((key) => ({
      keyId: key.id,
      publicKey: encodeBase64(key.keyPair.publicKey),
    })),
  );

  if (!result.success) {
    throw new Error(result.message);
  }
}

type PublishedSignedPreKey = NonNullable<
  Awaited<ReturnType<typeof getCurrentDeviceStateAction>>["activeSignedPreKey"]
>;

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
  if (
    !published ||
    !localActive?.kemKeyPair ||
    published.keyId !== localActive.id
  ) {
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
      equal(
        decodeBase64(published.kemPublicKey),
        localActive.kemKeyPair.publicKey,
      ) &&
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
    const state = await getCurrentDeviceStateAction(deviceId);
    if (!state.success) {
      throw new Error(state.error ?? "Failed to load device state.");
    }

    await rotateSignedPreKeyIfNeeded(deviceId, state.activeSignedPreKey);
    await sessionStore.pruneInactiveSignedPreKeys(SIGNED_PREKEY_GRACE_MS);

    const localCount = await sessionStore.countOneTimePreKeys();
    await refillOneTimePreKeysIfNeeded(
      deviceId,
      Math.min(localCount, state.oneTimePreKeyCount ?? localCount),
    );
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

  const result = await rotateSignedPreKeyAction({
    deviceId,
    signedPreKey: {
      keyId: nextSignedPreKeyId,
      publicKey: encodeBase64(nextSignedPreKey.publicKey),
      kemPublicKey: encodeBase64(nextKemKeyPair.publicKey),
      signature: encodeBase64(signature),
    },
  });

  if (!result.success) {
    throw new Error(result.message);
  }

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

export async function decryptConversationMessage(
  input: DecryptConversationMessageInput,
) {
  const ownDeviceId = await getOwnDeviceId();
  const cached = await sessionStore.getCachedPlaintext(
    input.message.id,
    ownDeviceId,
  );
  if (cached !== null) {
    return cached;
  }

  // Anything that isn't a well-formed ratchet message is rejected rather
  // than displayed: the server must not be able to inject plaintext.
  return decryptRatchetConversationMessage(input, ownDeviceId);
}

export function encodePlaintext(plaintext: string) {
  return encoder.encode(plaintext);
}

export function decodePlaintext(plaintext: Uint8Array) {
  return decoder.decode(plaintext);
}

/**
 * Picks which devices a message goes to, using a fresh device list. Throws an
 * explanation the user can act on when the contact can't be reached.
 */
export async function resolveMessageTargets(contact: {
  id: number;
  username: string | null;
}): Promise<TrustedDevice[]> {
  const current = await getChatDevicesAction(contact.id);
  if (!current) {
    throw new Error("Couldn't load devices. Check your connection and retry.");
  }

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
  const usablePin = (device: PublicDeviceInfo) =>
    isUsable(trustStateFor(device, trust))
      ? trust.pins.get(device.id)
      : undefined;

  // A replaced key is never skipped quietly: the message would look sent.
  if (
    capable.some((device) => trustStateFor(device, trust) === "changed") ||
    !capable.some(usablePin)
  ) {
    throw new Error(
      `${name}'s security keys changed. Open "Security" at the top of the chat to review them.`,
    );
  }

  const own = current.own.filter((device) => device.id !== trust.ownDeviceId);
  return [...capable, ...own]
    .map(usablePin)
    .filter((pin): pin is TrustedDevice => pin !== undefined);
}
