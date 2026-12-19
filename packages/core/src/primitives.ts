import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

export interface KeyPair {
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}

const AES_KEY_LENGTH = 32;

function getSubtle() {
  return globalThis.crypto.subtle;
}

function normalizeBytes(bytes: Uint8Array) {
  return Uint8Array.from(bytes);
}

function toArrayBuffer(bytes: Uint8Array) {
  const normalized = normalizeBytes(bytes);
  const buffer = new ArrayBuffer(normalized.byteLength);
  new Uint8Array(buffer).set(normalized);
  return buffer;
}

export function generateX25519KeyPair() {
  const privateKey = x25519.utils.randomSecretKey();
  const publicKey = x25519.getPublicKey(privateKey);
  return { privateKey, publicKey };
}

// PKCS#8 wrapping of a raw X25519 private key (RFC 8410).
const X25519_PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]);
const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));

async function webCryptoDH(privateKey: Uint8Array, publicKey: Uint8Array) {
  const subtle = getSubtle();
  const [ownKey, remoteKey] = await Promise.all([
    subtle.importKey(
      "pkcs8",
      toArrayBuffer(concat(X25519_PKCS8_PREFIX, privateKey)),
      { name: "X25519" },
      false,
      ["deriveBits"],
    ),
    subtle.importKey("raw", toArrayBuffer(publicKey), { name: "X25519" }, false, []),
  ]);
  return new Uint8Array(
    await subtle.deriveBits({ name: "X25519", public: remoteKey }, ownKey, 256),
  );
}

/**
 * Whether this browser's native X25519 gives exactly the RFC 7748 answer. Asked
 * once; where it is missing or wrong, the JavaScript implementation is used.
 */
let nativeX25519: Promise<boolean> | undefined;
function hasNativeX25519() {
  nativeX25519 ??= webCryptoDH(
    fromHex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"),
    fromHex("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"),
  ).then(
    (shared) =>
      equal(shared, fromHex("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742")),
    () => false,
  );
  return nativeX25519;
}

/**
 * Native where available: about ten times faster, and constant-time. Both
 * paths give identical output and both refuse a low-order public key, so the
 * choice can't change what is accepted. A refusal is never retried in JS.
 */
export async function x25519DH(privateKey: Uint8Array, publicKey: Uint8Array) {
  if (privateKey.length !== 32 || publicKey.length !== 32) {
    throw new Error("X25519 keys must be 32 bytes.");
  }
  return (await hasNativeX25519())
    ? webCryptoDH(privateKey, publicKey)
    : x25519.getSharedSecret(privateKey, publicKey);
}

/** ML-KEM-768, the post-quantum half of the handshake. */
export function generateKemKeyPair() {
  const { publicKey, secretKey } = ml_kem768.keygen();
  return { publicKey, privateKey: secretKey };
}

export function kemEncapsulate(publicKey: Uint8Array) {
  return ml_kem768.encapsulate(publicKey);
}

export function kemDecapsulate(cipherText: Uint8Array, privateKey: Uint8Array) {
  return ml_kem768.decapsulate(cipherText, privateKey);
}

export function generateEd25519KeyPair() {
  const privateKey = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(privateKey);
  return { privateKey, publicKey };
}

export function ed25519Sign(privateKey: Uint8Array, message: Uint8Array) {
  return ed25519.sign(message, privateKey);
}

export function ed25519Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) {
  return ed25519.verify(signature, message, publicKey);
}

export function hkdfDerive(ikm: Uint8Array, salt: Uint8Array, info: string, length: number) {
  return hkdf(sha256, ikm, salt, new TextEncoder().encode(info), length);
}

export function hmacSHA256(key: Uint8Array, data: Uint8Array) {
  return hmac(sha256, key, data);
}

async function importAesKey(rawKey: Uint8Array) {
  const normalizedKey = normalizeBytes(rawKey);
  if (normalizedKey.length !== AES_KEY_LENGTH) {
    throw new Error("AES-GCM key must be 32 bytes.");
  }

  return getSubtle().importKey(
    "raw",
    toArrayBuffer(normalizedKey),
    {
      name: "AES-GCM",
      length: 256,
    },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function aeadEncrypt(key: Uint8Array, plaintext: Uint8Array, ad: Uint8Array) {
  const cryptoKey = await importAesKey(key);
  const nonce = generateNonce();
  const normalizedPlaintext = normalizeBytes(plaintext);
  const normalizedAd = normalizeBytes(ad);
  const ciphertext = await getSubtle().encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(nonce),
      additionalData: toArrayBuffer(normalizedAd),
    },
    cryptoKey,
    toArrayBuffer(normalizedPlaintext),
  );

  return {
    ciphertext: new Uint8Array(ciphertext),
    nonce,
  };
}

export async function aeadDecrypt(
  key: Uint8Array,
  ciphertext: Uint8Array,
  nonce: Uint8Array,
  ad: Uint8Array,
) {
  const cryptoKey = await importAesKey(key);
  const normalizedCiphertext = normalizeBytes(ciphertext);
  const normalizedNonce = normalizeBytes(nonce);
  const normalizedAd = normalizeBytes(ad);
  const plaintext = await getSubtle().decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(normalizedNonce),
      additionalData: toArrayBuffer(normalizedAd),
    },
    cryptoKey,
    toArrayBuffer(normalizedCiphertext),
  );

  return new Uint8Array(plaintext);
}

export function generateNonce() {
  return globalThis.crypto.getRandomValues(new Uint8Array(12));
}

export function concat(...arrays: Uint8Array[]) {
  const totalLength = arrays.reduce((sum, current) => sum + current.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;

  for (const array of arrays) {
    result.set(array, offset);
    offset += array.length;
  }

  return result;
}

export function wipe(array: Uint8Array) {
  array.fill(0);
}

export function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }

  return diff === 0;
}
