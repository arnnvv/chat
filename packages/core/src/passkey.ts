import {
  decodeBase64,
  decodeBase64urlIgnorePadding,
  encodeBase64,
} from "@chat/core/encoding";
import {
  concat,
  ed25519Sign,
  ed25519Verify,
  equal,
} from "@chat/core/primitives";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";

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

/**
 * Published by the device that created the passkey. Its own key names the
 * passkey, which needs no prompt. This introduces a passkey to people who
 * trust the device; it is never a reason to trust the device.
 */
export interface PasskeyVouch {
  passkeyPublicKey: string;
  deviceSignature: string;
}

export type PasskeyProof = PasskeyCertificate | PasskeyVouch;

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
): PasskeyProof | null {
  if (!value || value.length > 4096) {
    return null;
  }
  try {
    const parsed = JSON.parse(value) as PasskeyCertificate & PasskeyVouch;
    if (
      typeof parsed?.passkeyPublicKey === "string" &&
      typeof parsed.deviceSignature === "string"
    ) {
      return {
        passkeyPublicKey: parsed.passkeyPublicKey,
        deviceSignature: parsed.deviceSignature,
      };
    }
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

function vouchMessage(keys: CertifiedKeys, passkeyPublicKey: string) {
  return encoder.encode(
    `chat/passkey-vouch/v1\n${keys.userId}\n${keys.identitySigningKey}\n${keys.identityDHKey}\n${passkeyPublicKey}`,
  );
}

export function vouchForPasskey(
  keys: CertifiedKeys,
  signingPrivateKey: Uint8Array,
  passkeyPublicKey: string,
): PasskeyVouch {
  return {
    passkeyPublicKey,
    deviceSignature: encodeBase64(
      ed25519Sign(signingPrivateKey, vouchMessage(keys, passkeyPublicKey)),
    ),
  };
}

export function verifyVouch(vouch: PasskeyVouch, keys: CertifiedKeys) {
  try {
    pointFromSpki(decodeBase64(vouch.passkeyPublicKey));
    return ed25519Verify(
      decodeBase64(keys.identitySigningKey),
      vouchMessage(keys, vouch.passkeyPublicKey),
      decodeBase64(vouch.deviceSignature),
    );
  } catch {
    return false;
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

/**
 * Creates the account's passkey, returning its public key. The fingerprint of
 * this device's keys is stored inside the passkey as its user handle, so later
 * devices learn which device was first from the passkey, not the server.
 */
export async function createPasskey(keys: CertifiedKeys, username: string) {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { id: window.location.hostname, name: "Chat" },
      user: {
        id: toBuffer(deviceChallenge(keys)),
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
  if (!publicKey) {
    throw new Error("This device could not create a passkey.");
  }
  return encodeBase64(new Uint8Array(publicKey));
}

/**
 * Asks an existing passkey to approve this device's keys. The signature shows
 * which of the passkeys the server lists the user really holds. Must be called
 * directly from a click, before anything slow is awaited.
 */
export async function certifyDevice(input: {
  keys: CertifiedKeys;
  knownPublicKeys: string[];
}): Promise<{
  certificate: PasskeyCertificate;
  firstDevice: Uint8Array | null;
}> {
  const relyingParty = currentRelyingParty();
  if (!relyingParty || !passkeysAvailable()) {
    throw new Error("Passkeys aren't available in this browser.");
  }

  const assertion = (await navigator.credentials.get({
    publicKey: {
      rpId: relyingParty.rpId,
      challenge: toBuffer(deviceChallenge(input.keys)),
      userVerification: "required",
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

  for (const passkeyPublicKey of input.knownPublicKeys) {
    const certificate = { passkeyPublicKey, ...signed };
    if (verifyCertificate(certificate, input.keys, relyingParty)) {
      return {
        certificate,
        firstDevice: response.userHandle
          ? new Uint8Array(response.userHandle)
          : null,
      };
    }
  }
  throw new Error("That passkey doesn't belong to this account.");
}
