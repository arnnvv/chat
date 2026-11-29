import { advanceChainKey } from "@chat/core/kdf-chain";
import {
  aeadDecrypt,
  aeadEncrypt,
  concat,
  equal,
  generateX25519KeyPair,
  hkdfDerive,
  type KeyPair,
  wipe,
  x25519DH,
} from "@chat/core/primitives";
import type { X3DHTransportData } from "@chat/core/wire-format";

const ROOT_KEY_LENGTH = 32;
const CHAIN_KEY_LENGTH = 32;
const MAX_SKIP = 256;
const MAX_STORED_SKIPPED_KEYS = 1000;
const X25519_KEY_LENGTH = 32;
const NONCE_LENGTH = 12;
const MAX_UINT32 = 0xffffffff;
const SKIPPED_KEY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EMPTY_ROOT_KEY = new Uint8Array(ROOT_KEY_LENGTH);

export interface MessageHeader {
  dhPublicKey: Uint8Array;
  prevChainLength: number;
  messageNumber: number;
}

export interface EncryptedEnvelope {
  header: MessageHeader;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
}

export interface SkippedMessageKey {
  messageKey: Uint8Array;
  timestamp: number;
}

export interface RatchetSession {
  remoteDeviceId: number;
  dhKeyPair: KeyPair;
  remoteDHPublicKey: Uint8Array | null;
  rootKey: Uint8Array;
  sendingChainKey: Uint8Array | null;
  sendMessageNumber: number;
  receivingChainKey: Uint8Array | null;
  recvMessageNumber: number;
  previousSendingChainLength: number;
  skippedKeys: Map<string, SkippedMessageKey>;
  /** X3DH associated data (IK_initiator || IK_responder). */
  associatedData: Uint8Array;
  /** The remote device's X25519 identity key this session was established with. */
  remoteIdentityDHKey: Uint8Array;
  /** The X3DH ephemeral key that created this session. */
  handshakeEphemeralKey: Uint8Array;
  /**
   * Set on the initiator until the first reply arrives, so every message can
   * carry the X3DH data and the session survives a lost first message.
   */
  pendingPreKey: X3DHTransportData | null;
}

export interface SessionBinding {
  associatedData: Uint8Array;
  remoteIdentityDHKey: Uint8Array;
  handshakeEphemeralKey: Uint8Array;
  pendingPreKey?: X3DHTransportData | null;
}

function cloneKeyPair(keyPair: KeyPair) {
  return {
    privateKey: new Uint8Array(keyPair.privateKey),
    publicKey: new Uint8Array(keyPair.publicKey),
  };
}

function cloneSession(session: RatchetSession): RatchetSession {
  return {
    remoteDeviceId: session.remoteDeviceId,
    dhKeyPair: cloneKeyPair(session.dhKeyPair),
    remoteDHPublicKey: session.remoteDHPublicKey
      ? new Uint8Array(session.remoteDHPublicKey)
      : null,
    rootKey: new Uint8Array(session.rootKey),
    sendingChainKey: session.sendingChainKey
      ? new Uint8Array(session.sendingChainKey)
      : null,
    sendMessageNumber: session.sendMessageNumber,
    receivingChainKey: session.receivingChainKey
      ? new Uint8Array(session.receivingChainKey)
      : null,
    recvMessageNumber: session.recvMessageNumber,
    previousSendingChainLength: session.previousSendingChainLength,
    skippedKeys: new Map(
      Array.from(session.skippedKeys.entries(), ([key, value]) => [
        key,
        {
          messageKey: new Uint8Array(value.messageKey),
          timestamp: value.timestamp,
        },
      ]),
    ),
    associatedData: new Uint8Array(session.associatedData),
    remoteIdentityDHKey: new Uint8Array(session.remoteIdentityDHKey),
    handshakeEphemeralKey: new Uint8Array(session.handshakeEphemeralKey),
    pendingPreKey: session.pendingPreKey ? { ...session.pendingPreKey } : null,
  };
}

function assertValidHeader(header: MessageHeader) {
  if (
    header.dhPublicKey.length !== X25519_KEY_LENGTH ||
    !Number.isInteger(header.prevChainLength) ||
    header.prevChainLength < 0 ||
    header.prevChainLength > MAX_UINT32 ||
    !Number.isInteger(header.messageNumber) ||
    header.messageNumber < 0 ||
    header.messageNumber > MAX_UINT32
  ) {
    throw new Error("Malformed message header.");
  }
}

function buildMessageAD(session: RatchetSession, header: MessageHeader) {
  return concat(session.associatedData, serializeHeader(header));
}

function enforceSkippedKeyLimit(session: RatchetSession) {
  const overflow = session.skippedKeys.size - MAX_STORED_SKIPPED_KEYS;
  if (overflow <= 0) {
    return;
  }

  const oldest = Array.from(session.skippedKeys.entries())
    .sort((a, b) => a[1].timestamp - b[1].timestamp)
    .slice(0, overflow);
  for (const [lookupKey, entry] of oldest) {
    wipe(entry.messageKey);
    session.skippedKeys.delete(lookupKey);
  }
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function buildLookupKey(publicKey: Uint8Array, messageNumber: number) {
  return `${bytesToHex(publicKey)}:${messageNumber}`;
}

export function serializeHeader(header: MessageHeader) {
  const buffer = new Uint8Array(40);
  buffer.set(header.dhPublicKey, 0);
  const view = new DataView(buffer.buffer);
  view.setUint32(32, header.prevChainLength, false);
  view.setUint32(36, header.messageNumber, false);
  return buffer;
}

function deriveRootAndChainKey(rootKey: Uint8Array, dhOutput: Uint8Array) {
  const derived = hkdfDerive(
    dhOutput,
    rootKey.length === 0 ? EMPTY_ROOT_KEY : rootKey,
    "ratchet",
    ROOT_KEY_LENGTH + CHAIN_KEY_LENGTH,
  );

  return {
    rootKey: derived.slice(0, ROOT_KEY_LENGTH),
    chainKey: derived.slice(ROOT_KEY_LENGTH),
  };
}

function pruneExpiredSkippedKeys(session: RatchetSession) {
  const cutoff = Date.now() - SKIPPED_KEY_TTL_MS;
  for (const [lookupKey, entry] of session.skippedKeys.entries()) {
    if (entry.timestamp < cutoff) {
      session.skippedKeys.delete(lookupKey);
    }
  }
}

function skipMessageKeys(session: RatchetSession, targetMessageNumber: number) {
  if (!session.receivingChainKey) {
    if (targetMessageNumber !== 0) {
      throw new Error("Receiving chain is not initialized.");
    }
    return session;
  }

  if (targetMessageNumber - session.recvMessageNumber > MAX_SKIP) {
    throw new Error("Too many skipped messages.");
  }

  const nextSession = cloneSession(session);
  while (nextSession.recvMessageNumber < targetMessageNumber) {
    if (!nextSession.receivingChainKey || !nextSession.remoteDHPublicKey) {
      throw new Error("Receiving chain is not initialized.");
    }

    const { nextChainKey, messageKey } = advanceChainKey(
      nextSession.receivingChainKey,
    );
    nextSession.skippedKeys.set(
      buildLookupKey(
        nextSession.remoteDHPublicKey,
        nextSession.recvMessageNumber,
      ),
      {
        messageKey,
        timestamp: Date.now(),
      },
    );
    nextSession.receivingChainKey = nextChainKey;
    nextSession.recvMessageNumber += 1;
  }

  enforceSkippedKeyLimit(nextSession);
  return nextSession;
}

function performDHRatchet(
  session: RatchetSession,
  remoteDHPublicKey: Uint8Array,
) {
  const nextSession = cloneSession(session);

  const receivingDhOutput = x25519DH(
    nextSession.dhKeyPair.privateKey,
    remoteDHPublicKey,
  );
  const receivingStep = deriveRootAndChainKey(
    nextSession.rootKey,
    receivingDhOutput,
  );

  nextSession.rootKey = receivingStep.rootKey;
  nextSession.receivingChainKey = receivingStep.chainKey;
  nextSession.remoteDHPublicKey = new Uint8Array(remoteDHPublicKey);
  nextSession.recvMessageNumber = 0;
  nextSession.previousSendingChainLength = nextSession.sendMessageNumber;

  const nextDhKeyPair = generateX25519KeyPair();
  const sendingDhOutput = x25519DH(
    nextDhKeyPair.privateKey,
    nextSession.remoteDHPublicKey,
  );
  const sendingStep = deriveRootAndChainKey(
    nextSession.rootKey,
    sendingDhOutput,
  );

  nextSession.rootKey = sendingStep.rootKey;
  nextSession.sendingChainKey = sendingStep.chainKey;
  nextSession.sendMessageNumber = 0;
  nextSession.dhKeyPair = nextDhKeyPair;

  return nextSession;
}

export function initRatchetAsInitiator(
  sharedSecret: Uint8Array,
  remotePublicKey: Uint8Array,
  remoteDeviceId: number,
  binding: SessionBinding,
): RatchetSession {
  const dhKeyPair = generateX25519KeyPair();
  const dhOutput = x25519DH(dhKeyPair.privateKey, remotePublicKey);
  const { rootKey, chainKey } = deriveRootAndChainKey(sharedSecret, dhOutput);

  return {
    remoteDeviceId,
    dhKeyPair,
    remoteDHPublicKey: new Uint8Array(remotePublicKey),
    rootKey,
    sendingChainKey: chainKey,
    sendMessageNumber: 0,
    receivingChainKey: null,
    recvMessageNumber: 0,
    previousSendingChainLength: 0,
    skippedKeys: new Map(),
    associatedData: new Uint8Array(binding.associatedData),
    remoteIdentityDHKey: new Uint8Array(binding.remoteIdentityDHKey),
    handshakeEphemeralKey: new Uint8Array(binding.handshakeEphemeralKey),
    pendingPreKey: binding.pendingPreKey ?? null,
  };
}

export function initRatchetAsResponder(
  sharedSecret: Uint8Array,
  ownKeyPair: KeyPair,
  remoteDeviceId: number,
  binding: SessionBinding,
): RatchetSession {
  return {
    remoteDeviceId,
    dhKeyPair: cloneKeyPair(ownKeyPair),
    remoteDHPublicKey: null,
    rootKey: new Uint8Array(sharedSecret),
    sendingChainKey: null,
    sendMessageNumber: 0,
    receivingChainKey: null,
    recvMessageNumber: 0,
    previousSendingChainLength: 0,
    skippedKeys: new Map(),
    associatedData: new Uint8Array(binding.associatedData),
    remoteIdentityDHKey: new Uint8Array(binding.remoteIdentityDHKey),
    handshakeEphemeralKey: new Uint8Array(binding.handshakeEphemeralKey),
    pendingPreKey: null,
  };
}

export async function ratchetEncrypt(
  session: RatchetSession,
  plaintext: Uint8Array,
) {
  const nextSession = cloneSession(session);
  pruneExpiredSkippedKeys(nextSession);

  if (!nextSession.sendingChainKey) {
    if (!nextSession.remoteDHPublicKey) {
      throw new Error("Remote ratchet public key is not set.");
    }

    nextSession.previousSendingChainLength = nextSession.sendMessageNumber;
    nextSession.dhKeyPair = generateX25519KeyPair();
    const dhOutput = x25519DH(
      nextSession.dhKeyPair.privateKey,
      nextSession.remoteDHPublicKey,
    );
    const { rootKey, chainKey } = deriveRootAndChainKey(
      nextSession.rootKey,
      dhOutput,
    );
    nextSession.rootKey = rootKey;
    nextSession.sendingChainKey = chainKey;
    nextSession.sendMessageNumber = 0;
  }

  const { nextChainKey, messageKey } = advanceChainKey(
    nextSession.sendingChainKey,
  );
  const header: MessageHeader = {
    dhPublicKey: new Uint8Array(nextSession.dhKeyPair.publicKey),
    prevChainLength: nextSession.previousSendingChainLength,
    messageNumber: nextSession.sendMessageNumber,
  };
  const associatedData = buildMessageAD(nextSession, header);
  const { ciphertext, nonce } = await aeadEncrypt(
    messageKey,
    plaintext,
    associatedData,
  );

  wipe(messageKey);

  nextSession.sendingChainKey = nextChainKey;
  nextSession.sendMessageNumber += 1;

  return {
    session: nextSession,
    envelope: {
      header,
      ciphertext,
      nonce,
    },
  };
}

export async function ratchetDecrypt(
  session: RatchetSession,
  envelope: EncryptedEnvelope,
) {
  assertValidHeader(envelope.header);
  if (envelope.nonce.length !== NONCE_LENGTH) {
    throw new Error("Malformed message nonce.");
  }

  let nextSession = cloneSession(session);
  pruneExpiredSkippedKeys(nextSession);

  const lookupKey = buildLookupKey(
    envelope.header.dhPublicKey,
    envelope.header.messageNumber,
  );
  const skippedKey = nextSession.skippedKeys.get(lookupKey);
  const associatedData = buildMessageAD(nextSession, envelope.header);

  if (skippedKey) {
    nextSession.skippedKeys.delete(lookupKey);
    try {
      const plaintext = await aeadDecrypt(
        skippedKey.messageKey,
        envelope.ciphertext,
        envelope.nonce,
        associatedData,
      );
      wipe(skippedKey.messageKey);
      return { session: nextSession, plaintext };
    } catch (error) {
      wipe(skippedKey.messageKey);
      throw error;
    }
  }

  const needsDHRatchet =
    !nextSession.remoteDHPublicKey ||
    !equal(nextSession.remoteDHPublicKey, envelope.header.dhPublicKey);

  if (needsDHRatchet) {
    nextSession = skipMessageKeys(nextSession, envelope.header.prevChainLength);
    nextSession = performDHRatchet(nextSession, envelope.header.dhPublicKey);
  }

  if (
    !needsDHRatchet &&
    envelope.header.messageNumber < nextSession.recvMessageNumber
  ) {
    throw new Error("Duplicate or replayed message.");
  }

  nextSession = skipMessageKeys(nextSession, envelope.header.messageNumber);

  if (!nextSession.receivingChainKey) {
    throw new Error("Receiving chain is not initialized.");
  }

  const { nextChainKey, messageKey } = advanceChainKey(
    nextSession.receivingChainKey,
  );
  const plaintext = await aeadDecrypt(
    messageKey,
    envelope.ciphertext,
    envelope.nonce,
    associatedData,
  );

  wipe(messageKey);

  nextSession.receivingChainKey = nextChainKey;
  nextSession.recvMessageNumber += 1;

  return { session: nextSession, plaintext };
}
