import {
  cryptoStore,
  getCryptoDB,
  TRUSTED_DEVICE_STORE_NAME,
  TRUSTED_PASSKEY_STORE_NAME,
} from "../crypto-store";
import { decodeBase64, encodeBase64 } from "../encoding";
import type { PublicDeviceInfo } from "../safe-user";
import {
  currentRelyingParty,
  deviceChallenge,
  parseCertificate,
  verifyCertificate,
  verifyVouch,
} from "./passkey";
import { equal } from "./primitives";
import { sessionStore } from "./session-store";

/**
 * Device keys this browser remembers. A contact's keys are trusted on first
 * use and may then be verified by comparing safety numbers. Either way, the
 * server can never replace a key that is stored here.
 */
export interface TrustedDevice {
  deviceId: number;
  userId: number;
  identitySigningKey: string;
  identityDHKey: string;
  /** When safety numbers were compared; null if only trusted on first use. */
  verifiedAt: number | null;
}

/**
 * verified: safety number compared. trusted: first use, not compared.
 * new: no key stored yet. changed: differs from the stored key.
 */
export type DeviceTrustState =
  | "verified"
  | "trusted"
  | "new"
  | "changed"
  | "unsupported";

/** A user's passkey as this browser remembers it. */
export interface TrustedPasskey {
  userId: number;
  publicKey: string;
  verifiedAt: number | null;
  /** True for the passkey this browser itself used during device setup. */
  own: boolean;
}

export interface TrustContext {
  passkeys: Map<number, TrustedPasskey>;
  pins: Map<number, TrustedDevice>;
  ownDeviceId: number | null;
  ownIdentity: { identitySigningKey: string; identityDHKey: string } | null;
}

const KEY_LENGTH = 32;

/** Re-encodes a base64 key canonically, or returns null if it is not 32 bytes. */
export function canonicalKey(value: string | null | undefined) {
  if (!value || value.length > 128) {
    return null;
  }
  try {
    const bytes = decodeBase64(value);
    return bytes.length === KEY_LENGTH ? encodeBase64(bytes) : null;
  } catch {
    return null;
  }
}

export function deviceKeys(device: PublicDeviceInfo) {
  const identitySigningKey = canonicalKey(device.identitySigningPublicKey);
  const identityDHKey = canonicalKey(device.publicKey);
  if (!identitySigningKey || !identityDHKey) {
    return null;
  }
  return { identitySigningKey, identityDHKey };
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function readAll<T>(store: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

/** The passkey that signed this device's keys, or null. */
export function certifyingPasskey(device: PublicDeviceInfo) {
  const keys = deviceKeys(device);
  const certificate = parseCertificate(device.passkeyCertificate);
  const relyingParty = currentRelyingParty();
  if (
    !keys ||
    !certificate ||
    "deviceSignature" in certificate ||
    !relyingParty
  ) {
    return null;
  }
  return verifyCertificate(
    certificate,
    { userId: device.userId, ...keys },
    relyingParty,
  )
    ? certificate.passkeyPublicKey
    : null;
}

/** The passkey this device names as its account's. Not proof of anything. */
function vouchedPasskey(device: PublicDeviceInfo) {
  const keys = deviceKeys(device);
  const proof = parseCertificate(device.passkeyCertificate);
  return keys &&
    proof &&
    "deviceSignature" in proof &&
    verifyVouch(proof, { userId: device.userId, ...keys })
    ? proof.passkeyPublicKey
    : null;
}

function introducedPasskey(devices: PublicDeviceInfo[]) {
  for (const device of [...devices].sort((a, b) => a.id - b.id)) {
    const publicKey = certifyingPasskey(device) ?? vouchedPasskey(device);
    if (publicKey) {
      return { device, publicKey };
    }
  }
  return null;
}

/** The passkey to compare and store for a user: that of their oldest device. */
export function passkeyOf(devices: PublicDeviceInfo[]) {
  return introducedPasskey(devices)?.publicKey ?? null;
}

function toPin(
  device: PublicDeviceInfo,
  verifiedAt: number | null,
): TrustedDevice | null {
  const keys = deviceKeys(device);
  return keys
    ? { deviceId: device.id, userId: device.userId, ...keys, verifiedAt }
    : null;
}

/**
 * Runs one read-modify-write over both trust stores in a single transaction,
 * so two tabs can't both believe they are seeing a contact for the first time.
 */
async function updateTrust(
  change: (
    current: { pins: TrustedDevice[]; passkeys: TrustedPasskey[] },
    stores: { pins: IDBObjectStore; passkeys: IDBObjectStore },
  ) => void,
) {
  const db = await getCryptoDB();
  const transaction = db.transaction(
    [TRUSTED_DEVICE_STORE_NAME, TRUSTED_PASSKEY_STORE_NAME],
    "readwrite",
  );
  const done = waitForTransaction(transaction);
  const pins = transaction.objectStore(TRUSTED_DEVICE_STORE_NAME);
  const passkeys = transaction.objectStore(TRUSTED_PASSKEY_STORE_NAME);
  const pinRequest = pins.getAll();
  const passkeyRequest = passkeys.getAll();
  passkeyRequest.onsuccess = () => {
    change(
      {
        pins: pinRequest.result as TrustedDevice[],
        passkeys: passkeyRequest.result as TrustedPasskey[],
      },
      { pins, passkeys },
    );
  };
  await done;
}

export const trustStore = {
  /** Stores exactly the keys and passkeys shown in the safety comparison. */
  pinDevices: (devices: PublicDeviceInfo[]) =>
    updateTrust(({ passkeys }, stores) => {
      const verifiedAt = Date.now();
      for (const device of devices) {
        const pin = toPin(device, verifiedAt);
        if (pin) {
          stores.pins.put(pin);
        }
      }
      for (const userId of new Set(devices.map((device) => device.userId))) {
        const existing = passkeys.find((entry) => entry.userId === userId);
        if (existing?.own) {
          continue;
        }
        const publicKey = passkeyOf(
          devices.filter((device) => device.userId === userId),
        );
        if (publicKey) {
          stores.passkeys.put({ userId, publicKey, verifiedAt, own: false });
        }
      }
    }),

  /**
   * Accepts a contact's current keys without comparing safety numbers. Only
   * ever called from an explicit choice; the contact stops being verified.
   */
  acceptWithoutVerifying: (userId: number, devices: PublicDeviceInfo[]) =>
    updateTrust(({ pins }, stores) => {
      const theirs = devices.filter((device) => device.userId === userId);
      for (const pin of pins) {
        if (pin.userId === userId) {
          stores.pins.put({ ...pin, verifiedAt: null });
        }
      }
      for (const device of theirs) {
        const pin = toPin(device, null);
        if (pin) {
          stores.pins.put(pin);
        }
      }
      const publicKey = passkeyOf(theirs);
      if (publicKey) {
        stores.passkeys.put({
          userId,
          publicKey,
          verifiedAt: null,
          own: false,
        });
      } else {
        stores.passkeys.delete(userId);
      }
    }),

  /**
   * Stores a contact's keys the first time they are seen. Never replaces a
   * stored key. Once a contact has a passkey, only devices it signed are
   * added. A verified contact never gains an unsigned device, or a new
   * passkey, without the user's say-so.
   */
  trustOnFirstUse: (userId: number, devices: PublicDeviceInfo[]) =>
    updateTrust(({ pins, passkeys }, stores) => {
      const theirs = devices.filter((device) => device.userId === userId);
      const verified = pins.some(
        (pin) => pin.userId === userId && pin.verifiedAt !== null,
      );
      let passkey = passkeys.find((entry) => entry.userId === userId);
      // The one device that introduced the passkey is accepted with it.
      let introducerId: number | undefined;
      if (!passkey && !verified) {
        const introduced = introducedPasskey(theirs);
        if (introduced) {
          const { publicKey } = introduced;
          introducerId = introduced.device.id;
          passkey = { userId, publicKey, verifiedAt: null, own: false };
          stores.passkeys.put(passkey);
        }
      }
      if (!passkey && verified) {
        return;
      }

      const known = new Set(pins.map((pin) => pin.deviceId));
      for (const device of theirs) {
        if (
          known.has(device.id) ||
          (passkey &&
            device.id !== introducerId &&
            certifyingPasskey(device) !== passkey.publicKey)
        ) {
          continue;
        }
        const pin = toPin(device, passkey?.verifiedAt ?? null);
        if (pin) {
          stores.pins.put(pin);
        }
      }
    }),

  /** Adds our own devices that our own passkey signed, and nothing else. */
  trustCertifiedOwnDevices: (devices: PublicDeviceInfo[]) =>
    updateTrust(({ pins, passkeys }, stores) => {
      const known = new Set(pins.map((pin) => pin.deviceId));
      for (const device of devices) {
        const passkey = passkeys.find(
          (entry) =>
            entry.userId === device.userId &&
            (entry.own || entry.verifiedAt !== null),
        );
        if (
          !passkey ||
          known.has(device.id) ||
          certifyingPasskey(device) !== passkey.publicKey
        ) {
          continue;
        }
        const pin = toPin(device, passkey.verifiedAt);
        if (pin) {
          stores.pins.put(pin);
        }
      }
    }),

  /**
   * Remembers the passkey the user just used on this browser, and trusts the
   * device whose fingerprint was read back from inside that passkey.
   */
  saveOwnPasskey: (
    userId: number,
    publicKey: string,
    firstDevice: Uint8Array | null = null,
    ownDevices: PublicDeviceInfo[] = [],
  ) =>
    updateTrust((_, stores) => {
      const verifiedAt = Date.now();
      stores.passkeys.put({ userId, publicKey, verifiedAt, own: true });
      for (const device of ownDevices) {
        const keys = deviceKeys(device);
        const pin = toPin(device, verifiedAt);
        if (
          firstDevice &&
          keys &&
          pin &&
          device.userId === userId &&
          equal(deviceChallenge({ userId, ...keys }), firstDevice)
        ) {
          stores.pins.put(pin);
        }
      }
    }),
};

export async function loadTrustContext(): Promise<TrustContext> {
  const db = await getCryptoDB();
  const transaction = db.transaction(
    [TRUSTED_DEVICE_STORE_NAME, TRUSTED_PASSKEY_STORE_NAME],
    "readonly",
  );
  const [pins, passkeys] = await Promise.all([
    readAll<TrustedDevice>(transaction.objectStore(TRUSTED_DEVICE_STORE_NAME)),
    readAll<TrustedPasskey>(
      transaction.objectStore(TRUSTED_PASSKEY_STORE_NAME),
    ),
  ]);
  const [storedDeviceId, identityKeys] = await Promise.all([
    cryptoStore.getDeviceId(),
    sessionStore.getIdentityKeys(),
  ]);

  const parsedDeviceId = storedDeviceId
    ? Number.parseInt(storedDeviceId, 10)
    : Number.NaN;

  return {
    pins: new Map(pins.map((pin) => [pin.deviceId, pin])),
    passkeys: new Map(passkeys.map((entry) => [entry.userId, entry])),
    ownDeviceId: Number.isInteger(parsedDeviceId) ? parsedDeviceId : null,
    ownIdentity: identityKeys
      ? {
          identitySigningKey: encodeBase64(
            identityKeys.signingKeyPair.publicKey,
          ),
          identityDHKey: encodeBase64(identityKeys.dhKeyPair.publicKey),
        }
      : null,
  };
}

export function isUsable(state: DeviceTrustState) {
  return state === "verified" || state === "trusted";
}

export function trustStateFor(
  device: PublicDeviceInfo,
  context: TrustContext,
): DeviceTrustState {
  const keys = deviceKeys(device);
  if (!keys) {
    return "unsupported";
  }

  // This browser's own device is trusted only if the server's copy of its
  // keys matches the private keys we actually hold.
  if (device.id === context.ownDeviceId) {
    return context.ownIdentity &&
      context.ownIdentity.identitySigningKey === keys.identitySigningKey &&
      context.ownIdentity.identityDHKey === keys.identityDHKey
      ? "verified"
      : "changed";
  }

  const pin = context.pins.get(device.id);
  if (!pin) {
    const passkey = context.passkeys.get(device.userId);
    if (passkey && certifyingPasskey(device) === passkey.publicKey) {
      return passkey.verifiedAt !== null ? "verified" : "trusted";
    }
    return "new";
  }

  if (
    pin.userId !== device.userId ||
    pin.identitySigningKey !== keys.identitySigningKey ||
    pin.identityDHKey !== keys.identityDHKey
  ) {
    return "changed";
  }

  return pin.verifiedAt !== null ? "verified" : "trusted";
}
