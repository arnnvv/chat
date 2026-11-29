import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  decodeBase64,
  decodeBase64urlIgnorePadding,
  encodeBase64,
} from "../encoding";
import { concat, equal } from "./primitives";

/**
 * A passkey assertion over one device's identity keys. Anyone holding the
 * passkey's public key can check that its owner approved that device.
 */
export interface PasskeyCertificate {
  /** SubjectPublicKeyInfo of a P-256 (ES256) passkey, base64. */
  passkeyPublicKey: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
}

export interface CertifiedKeys {
  userId: number;
  identitySigningKey: string;
  identityDHKey: string;
}

export interface RelyingParty {
  origin: string;
  rpId: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const ES256 = -7;
// DER prefix of an uncompressed P-256 SubjectPublicKeyInfo.
const P256_SPKI_PREFIX = decodeBase64(
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgA=",
).slice(0, 26);

export function deviceChallenge(keys: CertifiedKeys) {
  return sha256(
    encoder.encode(
      `chat/device-cert/v1\n${keys.userId}\n${keys.identitySigningKey}\n${keys.identityDHKey}`,
    ),
  );
}

function pointFromSpki(spki: Uint8Array) {
  if (
    spki.length !== 91 ||
    !equal(spki.slice(0, 26), P256_SPKI_PREFIX) ||
    spki[26] !== 0x04
  ) {
    throw new Error("Not a P-256 public key.");
  }
  return spki.slice(26);
}

export function parseCertificate(
  value: string | null | undefined,
): PasskeyCertificate | null {
  if (!value || value.length > 4096) {
    return null;
  }
  try {
    const parsed = JSON.parse(value) as PasskeyCertificate;
    return typeof parsed?.passkeyPublicKey === "string" &&
      typeof parsed.authenticatorData === "string" &&
      typeof parsed.clientDataJSON === "string" &&
      typeof parsed.signature === "string"
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/** True only if the passkey in the certificate signed exactly these keys here. */
export function verifyCertificate(
  certificate: PasskeyCertificate,
  keys: CertifiedKeys,
  relyingParty: RelyingParty,
) {
  try {
    const authenticatorData = decodeBase64(certificate.authenticatorData);
    const clientDataBytes = decodeBase64(certificate.clientDataJSON);
    const clientData = JSON.parse(decoder.decode(clientDataBytes)) as {
      type?: unknown;
      challenge?: unknown;
      origin?: unknown;
      crossOrigin?: unknown;
    };
    const flags = authenticatorData[32] ?? 0;

    if (
      clientData.type !== "webauthn.get" ||
      clientData.crossOrigin === true ||
      clientData.origin !== relyingParty.origin ||
      typeof clientData.challenge !== "string" ||
      !equal(
        decodeBase64urlIgnorePadding(clientData.challenge),
        deviceChallenge(keys),
      ) ||
      authenticatorData.length < 37 ||
      !equal(
        authenticatorData.slice(0, 32),
        sha256(encoder.encode(relyingParty.rpId)),
      ) ||
      (flags & USER_PRESENT) === 0 ||
      (flags & USER_VERIFIED) === 0
    ) {
      return false;
    }

    return p256.verify(
      decodeBase64(certificate.signature),
      concat(authenticatorData, sha256(clientDataBytes)),
      pointFromSpki(decodeBase64(certificate.passkeyPublicKey)),
      { format: "der", lowS: false },
    );
  } catch {
    return false;
  }
}

export function currentRelyingParty(): RelyingParty | null {
  const location = globalThis.location;
  return location ? { origin: location.origin, rpId: location.hostname } : null;
}

export function passkeysAvailable() {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential === "function" &&
    Boolean(navigator.credentials)
  );
}

function toBuffer(bytes: Uint8Array) {
  return Uint8Array.from(bytes).buffer;
}

export interface CreatedPasskey {
  id: ArrayBuffer;
  publicKey: string;
}

/**
 * Safari allows one passkey prompt per click and needs the page focused, so
 * creating and signing are separate steps, each started by its own click.
 */
export async function createPasskey(
  userId: number,
  username: string,
): Promise<CreatedPasskey> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { id: window.location.hostname, name: "Chat" },
      user: {
        id: toBuffer(encoder.encode(`chat-user-${userId}`)),
        name: username,
        displayName: username,
      },
      challenge: toBuffer(crypto.getRandomValues(new Uint8Array(32))),
      pubKeyCredParams: [{ type: "public-key", alg: ES256 }],
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
      attestation: "none",
    },
  })) as PublicKeyCredential | null;
  const response = credential?.response as
    | AuthenticatorAttestationResponse
    | undefined;
  const publicKey = response?.getPublicKey();
  if (!credential || !publicKey) {
    throw new Error("This device could not create a passkey.");
  }
  return {
    id: credential.rawId,
    publicKey: encodeBase64(new Uint8Array(publicKey)),
  };
}

/**
 * Asks the user's passkey to approve this device's keys. Pass `created` for a
 * passkey made a moment ago; otherwise `knownPublicKeys` are the passkeys the
 * server lists, and the signature shows which one the user really holds.
 * Must be called directly from a click, before anything slow is awaited.
 */
export async function certifyDevice(input: {
  keys: CertifiedKeys;
  knownPublicKeys: string[];
  created?: CreatedPasskey;
}): Promise<PasskeyCertificate> {
  const relyingParty = currentRelyingParty();
  if (!relyingParty || !passkeysAvailable()) {
    throw new Error("Passkeys aren't available in this browser.");
  }

  const { created } = input;
  const challenge = deviceChallenge(input.keys);
  const assertion = (await navigator.credentials.get({
    publicKey: {
      rpId: relyingParty.rpId,
      challenge: toBuffer(challenge),
      userVerification: "required",
      ...(created
        ? { allowCredentials: [{ type: "public-key", id: created.id }] }
        : {}),
    },
  })) as PublicKeyCredential | null;
  if (!assertion) {
    throw new Error("The passkey request was cancelled.");
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  const signed = {
    authenticatorData: encodeBase64(new Uint8Array(response.authenticatorData)),
    clientDataJSON: encodeBase64(new Uint8Array(response.clientDataJSON)),
    signature: encodeBase64(new Uint8Array(response.signature)),
  };

  for (const passkeyPublicKey of created
    ? [created.publicKey]
    : input.knownPublicKeys) {
    const certificate = { passkeyPublicKey, ...signed };
    if (verifyCertificate(certificate, input.keys, relyingParty)) {
      return certificate;
    }
  }
  throw new Error("That passkey doesn't belong to this account.");
}
