import type {
  EncryptedEnvelope,
  MessageHeader,
} from "@chat/core/double-ratchet";
import { decodeBase64, encodeBase64 } from "@chat/core/encoding";

const X25519_KEY_LENGTH = 32;
const NONCE_LENGTH = 12;
const KEM_CIPHERTEXT_LENGTH = 1088;
const GCM_TAG_LENGTH = 16;
const MAX_CIPHERTEXT_BASE64_LENGTH = 512 * 1024;
const MAX_UINT32 = 0xffffffff;
const MAX_KEY_ID = 0x7fffffff;

export interface X3DHTransportData {
  senderIdentityDHKey: string;
  senderEphemeralKey: string;
  kemCiphertext: string;
  usedSignedPreKeyId: number;
  usedOneTimePreKeyId?: number;
}

export interface RatchetRecipientPayload {
  header: {
    dhPub: string;
    pn: number;
    n: number;
  };
  ct: string;
  nonce: string;
  x3dh?: X3DHTransportData;
}

export interface RatchetMessagePayload {
  v: 2;
  senderDeviceId: number;
  recipients: Record<number, RatchetRecipientPayload>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUint32(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_UINT32
  );
}

function isKeyId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_KEY_ID
  );
}

function decodesToLength(value: unknown, length: number) {
  if (typeof value !== "string" || value.length > Math.ceil(length / 3) * 4) {
    return false;
  }
  try {
    return decodeBase64(value).length === length;
  } catch {
    return false;
  }
}

function isX3DHTransportData(value: unknown): value is X3DHTransportData {
  return (
    isRecord(value) &&
    decodesToLength(value.senderIdentityDHKey, X25519_KEY_LENGTH) &&
    decodesToLength(value.senderEphemeralKey, X25519_KEY_LENGTH) &&
    decodesToLength(value.kemCiphertext, KEM_CIPHERTEXT_LENGTH) &&
    isKeyId(value.usedSignedPreKeyId) &&
    (value.usedOneTimePreKeyId === undefined ||
      isKeyId(value.usedOneTimePreKeyId))
  );
}

export function isRatchetRecipientPayload(
  value: unknown,
): value is RatchetRecipientPayload {
  if (!isRecord(value) || !isRecord(value.header)) {
    return false;
  }

  return (
    decodesToLength(value.header.dhPub, X25519_KEY_LENGTH) &&
    isUint32(value.header.pn) &&
    isUint32(value.header.n) &&
    typeof value.ct === "string" &&
    value.ct.length > 0 &&
    value.ct.length <= MAX_CIPHERTEXT_BASE64_LENGTH &&
    decodesToLength(value.nonce, NONCE_LENGTH) &&
    (value.x3dh === undefined || isX3DHTransportData(value.x3dh))
  );
}

export function isRatchetMessagePayload(
  payload: unknown,
): payload is RatchetMessagePayload {
  return (
    isRecord(payload) &&
    payload.v === 2 &&
    isKeyId(payload.senderDeviceId) &&
    isRecord(payload.recipients)
  );
}

export function envelopeToTransport(
  envelope: EncryptedEnvelope,
  x3dh?: X3DHTransportData,
): RatchetRecipientPayload {
  return {
    header: {
      dhPub: encodeBase64(envelope.header.dhPublicKey),
      pn: envelope.header.prevChainLength,
      n: envelope.header.messageNumber,
    },
    ct: encodeBase64(envelope.ciphertext),
    nonce: encodeBase64(envelope.nonce),
    ...(x3dh ? { x3dh } : {}),
  };
}

/** Throws if the payload is malformed; callers should validate first. */
export function transportToEnvelope(
  payload: RatchetRecipientPayload,
): EncryptedEnvelope {
  if (!isRatchetRecipientPayload(payload)) {
    throw new Error("Malformed ratchet message.");
  }

  const ciphertext = decodeBase64(payload.ct);
  if (ciphertext.length < GCM_TAG_LENGTH) {
    throw new Error("Ciphertext is too short.");
  }

  return {
    header: {
      dhPublicKey: decodeBase64(payload.header.dhPub),
      prevChainLength: payload.header.pn,
      messageNumber: payload.header.n,
    } satisfies MessageHeader,
    ciphertext,
    nonce: decodeBase64(payload.nonce),
  };
}

export function parseStoredMessagePayload(content: string): unknown {
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return null;
  }
}
