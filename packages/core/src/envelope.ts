import { encodeBase64 } from "@chat/core/encoding";
import { concat } from "@chat/core/primitives";
import { sha256 } from "@noble/hashes/sha2.js";

/**
 * What is actually encrypted. The server chooses a message's id, time, sender
 * and chat, so everything that matters is repeated inside the ciphertext.
 */
export interface MessageEnvelope {
  id: string;
  from: number;
  to: number;
  sentAt: number;
  body: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
// Starts with NUL, so text from older clients can't be mistaken for it. The
// marker is inside the ciphertext, so the server can't strip it to downgrade.
const MAGIC = encoder.encode("\0chat/message/v3\n");
const PADDING_BLOCK = 256;

function hasMagic(bytes: Uint8Array) {
  return (
    bytes.length >= MAGIC.length && MAGIC.every((byte, i) => bytes[i] === byte)
  );
}

/** Layout: magic, uint32 length, JSON, zeros up to a multiple of 256 bytes. */
export function sealEnvelope(envelope: MessageEnvelope) {
  const json = encoder.encode(JSON.stringify(envelope));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.length);
  const used = MAGIC.length + 4 + json.length;
  const padding = (PADDING_BLOCK - (used % PADDING_BLOCK)) % PADDING_BLOCK;
  return concat(MAGIC, length, json, new Uint8Array(padding));
}

/** Throws if the envelope was not written for exactly this message. */
export function openEnvelope(
  bytes: Uint8Array,
  message: {
    senderId: number;
    recipientId: number;
    clientMessageId: string | null;
  },
): { body: string; sentAt: number | null } {
  if (!hasMagic(bytes)) {
    // Written by a client from before envelopes existed.
    return { body: decoder.decode(bytes), sentAt: null };
  }

  const start = MAGIC.length + 4;
  if (bytes.length < start) {
    throw new Error("Truncated message.");
  }
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(
    MAGIC.length,
  );
  if (length > bytes.length - start) {
    throw new Error("Truncated message.");
  }
  const envelope = JSON.parse(
    decoder.decode(bytes.subarray(start, start + length)),
  ) as Partial<MessageEnvelope> | null;

  if (
    typeof envelope?.body !== "string" ||
    typeof envelope.sentAt !== "number" ||
    envelope.from !== message.senderId ||
    envelope.to !== message.recipientId ||
    envelope.id !== message.clientMessageId
  ) {
    throw new Error("Message does not belong here.");
  }
  return { body: envelope.body, sentAt: envelope.sentAt };
}

/** Ties locally stored text to one exact message, not just to a server id. */
export function messageDigest(message: {
  senderId: number;
  recipientId: number;
  content: string;
}) {
  return encodeBase64(
    sha256(
      encoder.encode(
        `chat/cache/v1\n${message.senderId}\n${message.recipientId}\n${message.content}`,
      ),
    ),
  );
}
