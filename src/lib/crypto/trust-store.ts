import {
  cryptoStore,
  getCryptoDB,
  TRUSTED_DEVICE_STORE_NAME,
} from "../crypto-store";
import { decodeBase64, encodeBase64 } from "../encoding";
import type { PublicDeviceInfo } from "../safe-user";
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

export interface TrustContext {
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

async function getAllPins() {
  const db = await getCryptoDB();
  const transaction = db.transaction(TRUSTED_DEVICE_STORE_NAME, "readonly");
  const request = transaction.objectStore(TRUSTED_DEVICE_STORE_NAME).getAll();
  const records = await new Promise<TrustedDevice[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as TrustedDevice[]);
    request.onerror = () => reject(request.error);
  });
  await waitForTransaction(transaction);
  return new Map(records.map((record) => [record.deviceId, record]));
}

async function putPins(
  devices: PublicDeviceInfo[],
  verifiedAt: number | null,
  clearVerifiedUserId?: number,
) {
  const db = await getCryptoDB();
  const transaction = db.transaction(TRUSTED_DEVICE_STORE_NAME, "readwrite");
  const done = waitForTransaction(transaction);
  const store = transaction.objectStore(TRUSTED_DEVICE_STORE_NAME);

  const putAll = () => {
    for (const device of devices) {
      const keys = deviceKeys(device);
      if (keys) {
        store.put({
          deviceId: device.id,
          userId: device.userId,
          ...keys,
          verifiedAt,
        } satisfies TrustedDevice);
      }
    }
  };

  if (clearVerifiedUserId === undefined) {
    putAll();
  } else {
    const request = store.getAll();
    request.onsuccess = () => {
      for (const pin of request.result as TrustedDevice[]) {
        if (pin.userId === clearVerifiedUserId) {
          store.put({ ...pin, verifiedAt: null });
        }
      }
      putAll();
    };
  }

  await done;
}

export const trustStore = {
  /** Stores exactly the keys shown in the safety-number comparison. */
  pinDevices: (devices: PublicDeviceInfo[]) => putPins(devices, Date.now()),

  /**
   * Accepts a contact's current keys without comparing safety numbers. Only
   * ever called from an explicit choice; the contact stops being verified.
   */
  acceptWithoutVerifying: (userId: number, devices: PublicDeviceInfo[]) =>
    putPins(
      devices.filter((device) => device.userId === userId),
      null,
      userId,
    ),

  /**
   * Stores a contact's keys the first time they are seen. Never replaces a
   * stored key, and never adds a device to a contact the user has verified:
   * that would let the server undo the verification. The check and the write
   * share one transaction, so two tabs can't both be "first".
   */
  trustOnFirstUse: async (userId: number, devices: PublicDeviceInfo[]) => {
    const db = await getCryptoDB();
    const transaction = db.transaction(TRUSTED_DEVICE_STORE_NAME, "readwrite");
    const done = waitForTransaction(transaction);
    const store = transaction.objectStore(TRUSTED_DEVICE_STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const pins = request.result as TrustedDevice[];
      if (
        pins.some((pin) => pin.userId === userId && pin.verifiedAt !== null)
      ) {
        return;
      }
      const known = new Set(pins.map((pin) => pin.deviceId));
      for (const device of devices) {
        const keys = deviceKeys(device);
        if (device.userId === userId && keys && !known.has(device.id)) {
          store.put({
            deviceId: device.id,
            userId,
            ...keys,
            verifiedAt: null,
          } satisfies TrustedDevice);
        }
      }
    };

    await done;
  },
};

export function isUsable(state: DeviceTrustState) {
  return state === "verified" || state === "trusted";
}

export async function loadTrustContext(): Promise<TrustContext> {
  const [pins, storedDeviceId, identityKeys] = await Promise.all([
    getAllPins(),
    cryptoStore.getDeviceId(),
    sessionStore.getIdentityKeys(),
  ]);

  const parsedDeviceId = storedDeviceId
    ? Number.parseInt(storedDeviceId, 10)
    : Number.NaN;

  return {
    pins,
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
