import {
  cryptoStore,
  getCryptoDB,
  TRUSTED_DEVICE_STORE_NAME,
  TRUSTED_PASSKEY_STORE_NAME,
} from "@chat/core/crypto-store";
import { decodeBase64, encodeBase64 } from "@chat/core/encoding";
import {
  currentRelyingParty,
  deviceChallenge,
  parseCertificate,
  verifyCertificate,
  verifyVouch,
} from "@chat/core/passkey";
import { equal } from "@chat/core/primitives";
import { sessionStore } from "@chat/core/session-store";
import type { PublicDeviceInfo } from "@chat/core/types";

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
export type DeviceTrustState = "verified" | "trusted" | "new" | "changed" | "unsupported";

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
  if (!keys || !certificate || "deviceSignature" in certificate || !relyingParty) {
    return null;
  }
  return verifyCertificate(certificate, { userId: device.userId, ...keys }, relyingParty)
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

function toPin(device: PublicDeviceInfo, verifiedAt: number | null) {
  const keys = deviceKeys(device);
  return keys ? { deviceId: device.id, userId: device.userId, ...keys, verifiedAt } : null;
}

const trustListeners = new Set<(userIds: ReadonlySet<number>) => void>();

/** Notifies the UI after a local trust write has committed. */
export function onTrustChanged(listener: (userIds: ReadonlySet<number>) => void) {
  trustListeners.add(listener);
  return () => {
    trustListeners.delete(listener);
  };
}

/**
 * Runs one read-modify-write over both trust stores in a single transaction,
 * so two tabs can't both believe they are seeing a contact for the first time.
 */
async function updateTrust(
  change: (
    current: { pins: TrustedDevice[]; passkeys: TrustedPasskey[] },
    stores: {
      pins: { put: (pin: TrustedDevice) => void };
      passkeys: { put: (passkey: TrustedPasskey) => void; delete: (userId: number) => void };
    },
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
  const changed = new Set<number>();
  passkeyRequest.onsuccess = () => {
    change(
      {
        pins: pinRequest.result as TrustedDevice[],
        passkeys: passkeyRequest.result as TrustedPasskey[],
      },
      {
        pins: {
          put(pin) {
            pins.put(pin);
            changed.add(pin.userId);
          },
        },
        passkeys: {
          put(passkey) {
            passkeys.put(passkey);
            changed.add(passkey.userId);
          },
          delete(userId) {
            passkeys.delete(userId);
            changed.add(userId);
          },
        },
      },
    );
  };
  await done;
  if (changed.size) {
    for (const listener of trustListeners) listener(changed);
  }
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
        const publicKey = passkeyOf(devices.filter((device) => device.userId === userId));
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
   * Stores a contact's keys the first time that contact is seen. After that,
   * a device is added only if the contact's passkey signed it, and a passkey
   * only if a device we already trust names it. Anything else waits for the
   * user, or the server could add a device of its own at any time.
   */
  trustOnFirstUse: (userId: number, devices: PublicDeviceInfo[]) =>
    updateTrust(({ pins, passkeys }, stores) => {
      const theirs = devices.filter((device) => device.userId === userId);
      const known = pins.filter((pin) => pin.userId === userId);
      const firstUse = known.length === 0;
      const verified = known.some((pin) => pin.verifiedAt !== null);
      const isPinned = (device: PublicDeviceInfo) => {
        const keys = deviceKeys(device);
        return known.some(
          (pin) =>
            pin.deviceId === device.id &&
            pin.identitySigningKey === keys?.identitySigningKey &&
            pin.identityDHKey === keys?.identityDHKey,
        );
      };

      let passkey = passkeys.find((entry) => entry.userId === userId);
      // The one device that introduced the passkey is accepted with it.
      let introducerId: number | undefined;
      if (!passkey && !verified) {
        // Only a vouch is signed by the device itself. Anyone who has a
        // passkey can certify somebody else's public keys.
        const introduced = introducedPasskey(
          firstUse
            ? theirs
            : theirs.filter((device) => isPinned(device) && vouchedPasskey(device) !== null),
        );
        if (introduced) {
          introducerId = introduced.device.id;
          passkey = {
            userId,
            publicKey: introduced.publicKey,
            verifiedAt: null,
            own: false,
          };
          stores.passkeys.put(passkey);
        }
      }

      const usedIds = new Set(pins.map((pin) => pin.deviceId));
      for (const device of theirs) {
        // Checked first: a device already pinned needs no signature check.
        if (usedIds.has(device.id)) {
          continue;
        }
        const signed = passkey !== undefined && certifyingPasskey(device) === passkey.publicKey;
        const allowed = passkey ? signed || (firstUse && device.id === introducerId) : firstUse;
        if (!allowed) {
          continue;
        }
        const pin = toPin(device, passkey?.verifiedAt ?? null);
        if (pin) {
          stores.pins.put(pin);
        }
      }
    }),

  /** Approves one of our own devices after its code was compared by hand. */
  approveOwnDevice: (device: PublicDeviceInfo) =>
    updateTrust((_, stores) => {
      const pin = toPin(device, Date.now());
      if (pin) {
        stores.pins.put(pin);
      }
    }),

  /** Adds our own devices that our own passkey signed, and nothing else. */
  trustCertifiedOwnDevices: (devices: PublicDeviceInfo[]) =>
    updateTrust(({ pins, passkeys }, stores) => {
      const known = new Set(pins.map((pin) => pin.deviceId));
      for (const device of devices) {
        const passkey = passkeys.find(
          (entry) => entry.userId === device.userId && (entry.own || entry.verifiedAt !== null),
        );
        if (!passkey || known.has(device.id) || certifyingPasskey(device) !== passkey.publicKey) {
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

export async function loadTrustContext() {
  const db = await getCryptoDB();
  const transaction = db.transaction(
    [TRUSTED_DEVICE_STORE_NAME, TRUSTED_PASSKEY_STORE_NAME],
    "readonly",
  );
  const [pins, passkeys] = await Promise.all([
    readAll<TrustedDevice>(transaction.objectStore(TRUSTED_DEVICE_STORE_NAME)),
    readAll<TrustedPasskey>(transaction.objectStore(TRUSTED_PASSKEY_STORE_NAME)),
  ]);
  const [storedDeviceId, identityKeys] = await Promise.all([
    cryptoStore.getDeviceId(),
    sessionStore.getIdentityKeys(),
  ]);

  const parsedDeviceId = storedDeviceId ? Number.parseInt(storedDeviceId, 10) : Number.NaN;

  return {
    pins: new Map(pins.map((pin) => [pin.deviceId, pin])),
    passkeys: new Map(passkeys.map((entry) => [entry.userId, entry])),
    ownDeviceId: Number.isInteger(parsedDeviceId) ? parsedDeviceId : null,
    ownIdentity: identityKeys
      ? {
          identitySigningKey: encodeBase64(identityKeys.signingKeyPair.publicKey),
          identityDHKey: encodeBase64(identityKeys.dhKeyPair.publicKey),
        }
      : null,
  };
}

export function isUsable(state: DeviceTrustState) {
  return state === "verified" || state === "trusted";
}

export function trustStateFor(device: PublicDeviceInfo, context: TrustContext): DeviceTrustState {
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
