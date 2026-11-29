import {
  concat,
  ed25519Verify,
  generateX25519KeyPair,
  hkdfDerive,
  type KeyPair,
  x25519DH,
} from "./primitives";

export const X25519_KEY_LENGTH = 32;
export const ED25519_PUBLIC_KEY_LENGTH = 32;
export const ED25519_SIGNATURE_LENGTH = 64;

const encoder = new TextEncoder();
const SIGNED_PREKEY_CONTEXT = encoder.encode("chat/signed-prekey/v2");
const X3DH_INFO = "chat/X3DH/v2";
const ZERO_SALT = new Uint8Array(32);
// X3DH spec section 2.2: prepend 32 0xFF bytes when the curve is X25519.
const X3DH_KDF_PREFIX = new Uint8Array(32).fill(0xff);

export interface KeyBundle {
  identityKey: Uint8Array;
  identityDHKey: Uint8Array;
  signedPreKey: Uint8Array;
  signedPreKeySig: Uint8Array;
  signedPreKeyId: number;
  oneTimePreKey?: Uint8Array;
  oneTimePreKeyId?: number;
}

export interface X3DHResult {
  sharedSecret: Uint8Array;
  associatedData: Uint8Array;
  ephemeralPublicKey: Uint8Array;
  usedSignedPreKeyId: number;
  usedOneTimePreKeyId?: number;
}

function assertLength(value: Uint8Array, length: number, label: string) {
  if (value.length !== length) {
    throw new Error(`${label} has an invalid length.`);
  }
}

export function signedPreKeySignatureMessage(
  identityDHKey: Uint8Array,
  signedPreKey: Uint8Array,
) {
  assertLength(identityDHKey, X25519_KEY_LENGTH, "Identity DH key");
  assertLength(signedPreKey, X25519_KEY_LENGTH, "Signed pre-key");
  return concat(SIGNED_PREKEY_CONTEXT, identityDHKey, signedPreKey);
}

/** AD = IK_initiator || IK_responder, bound into every message of the session. */
export function buildAssociatedData(
  initiatorIdentityDHKey: Uint8Array,
  responderIdentityDHKey: Uint8Array,
) {
  assertLength(initiatorIdentityDHKey, X25519_KEY_LENGTH, "Initiator key");
  assertLength(responderIdentityDHKey, X25519_KEY_LENGTH, "Responder key");
  return concat(initiatorIdentityDHKey, responderIdentityDHKey);
}

function deriveSharedSecret(dhParts: Uint8Array[]) {
  return hkdfDerive(
    concat(X3DH_KDF_PREFIX, ...dhParts),
    ZERO_SALT,
    X3DH_INFO,
    32,
  );
}

/** The signature covers the DH identity key, tying it to the signing key. */
export function verifySignedPreKey(
  identityKey: Uint8Array,
  identityDHKey: Uint8Array,
  signedPreKey: Uint8Array,
  signature: Uint8Array,
) {
  return ed25519Verify(
    identityKey,
    signedPreKeySignatureMessage(identityDHKey, signedPreKey),
    signature,
  );
}

export function initiateX3DH(
  ownIdentityDH: KeyPair,
  remoteBundle: KeyBundle,
): X3DHResult {
  assertLength(
    remoteBundle.identityKey,
    ED25519_PUBLIC_KEY_LENGTH,
    "Remote identity key",
  );
  assertLength(
    remoteBundle.signedPreKeySig,
    ED25519_SIGNATURE_LENGTH,
    "Signed pre-key signature",
  );
  if (remoteBundle.oneTimePreKey) {
    assertLength(
      remoteBundle.oneTimePreKey,
      X25519_KEY_LENGTH,
      "One-time pre-key",
    );
  }

  const isValidSignature = verifySignedPreKey(
    remoteBundle.identityKey,
    remoteBundle.identityDHKey,
    remoteBundle.signedPreKey,
    remoteBundle.signedPreKeySig,
  );

  if (!isValidSignature) {
    throw new Error("Remote signed pre-key signature is invalid.");
  }

  const ephemeralKeyPair = generateX25519KeyPair();
  const dhParts = [
    x25519DH(ownIdentityDH.privateKey, remoteBundle.signedPreKey),
    x25519DH(ephemeralKeyPair.privateKey, remoteBundle.identityDHKey),
    x25519DH(ephemeralKeyPair.privateKey, remoteBundle.signedPreKey),
  ];

  if (remoteBundle.oneTimePreKey) {
    dhParts.push(
      x25519DH(ephemeralKeyPair.privateKey, remoteBundle.oneTimePreKey),
    );
  }

  return {
    sharedSecret: deriveSharedSecret(dhParts),
    associatedData: buildAssociatedData(
      ownIdentityDH.publicKey,
      remoteBundle.identityDHKey,
    ),
    ephemeralPublicKey: ephemeralKeyPair.publicKey,
    usedSignedPreKeyId: remoteBundle.signedPreKeyId,
    usedOneTimePreKeyId: remoteBundle.oneTimePreKey
      ? remoteBundle.oneTimePreKeyId
      : undefined,
  };
}

export function respondX3DH(
  ownIdentityDHPrivate: Uint8Array,
  ownSignedPreKeyPrivate: Uint8Array,
  ownOneTimePreKeyPrivate: Uint8Array | null,
  remoteIdentityDHPublic: Uint8Array,
  remoteEphemeralPublic: Uint8Array,
) {
  assertLength(remoteIdentityDHPublic, X25519_KEY_LENGTH, "Sender identity");
  assertLength(remoteEphemeralPublic, X25519_KEY_LENGTH, "Sender ephemeral");

  const dhParts = [
    x25519DH(ownSignedPreKeyPrivate, remoteIdentityDHPublic),
    x25519DH(ownIdentityDHPrivate, remoteEphemeralPublic),
    x25519DH(ownSignedPreKeyPrivate, remoteEphemeralPublic),
  ];

  if (ownOneTimePreKeyPrivate) {
    dhParts.push(x25519DH(ownOneTimePreKeyPrivate, remoteEphemeralPublic));
  }

  return deriveSharedSecret(dhParts);
}
