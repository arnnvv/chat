import {
  certifyingPasskey,
  deviceKeys,
  isUsable,
  passkeyOf,
  type TrustContext,
  trustStateFor,
} from "@chat/core/trust-store";
import type { PublicDeviceInfo } from "@chat/core/types";
import { sha512 } from "@noble/hashes/sha2.js";

const encoder = new TextEncoder();

export interface SafetyNumberParty {
  userId: number;
  devices: PublicDeviceInfo[];
  /** The passkey this browser stored for the user, if any. */
  passkey?: string;
}

function digitGroups(digest: Uint8Array, groups: number) {
  const result: string[] = [];
  for (let group = 0; group < groups; group++) {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      value = value * 256 + digest[group * 5 + i];
    }
    result.push(String(value % 100000).padStart(5, "0"));
  }
  return result.join(" ");
}

/** Devices that can take part in encrypted messaging, sorted by id. */
export function capableDevices(devices: PublicDeviceInfo[]) {
  return devices
    .filter((device) => deviceKeys(device) !== null)
    .sort((a, b) => a.id - b.id);
}

/**
 * Both sides of a comparison, as this browser knows them. Our own side holds
 * only devices we have approved ourselves. A device the server invented for us
 * is then in the contact's number but not in ours, so the numbers differ.
 */
export function safetyNumberParties(
  ownUserId: number,
  contactId: number,
  devices: { own: PublicDeviceInfo[]; contact: PublicDeviceInfo[] },
  trust: TrustContext,
) {
  return {
    own: {
      userId: ownUserId,
      devices: capableDevices(devices.own).filter(
        (device) =>
          device.userId === ownUserId && isUsable(trustStateFor(device, trust)),
      ),
      passkey: trust.passkeys.get(ownUserId)?.publicKey,
    },
    contact: {
      userId: contactId,
      devices: capableDevices(devices.contact).filter(
        (device) => device.userId === contactId,
      ),
      passkey: trust.passkeys.get(contactId)?.publicKey,
    },
  };
}

/**
 * A 60-digit number covering both users and both identity keys (Ed25519 and
 * X25519) of every device in the comparison.
 */
export function generateSafetyNumber(
  partyA: SafetyNumberParty,
  partyB: SafetyNumberParty,
) {
  const lines = ["chat/safety-number/v2"];
  for (const party of [partyA, partyB].sort((a, b) => a.userId - b.userId)) {
    lines.push(`user:${party.userId}`);
    const devices = capableDevices(party.devices);
    const passkey = party.passkey ?? passkeyOf(devices);
    if (passkey) {
      lines.push(`passkey:${passkey}`);
    }
    for (const device of devices) {
      const keys = deviceKeys(device);
      // Devices the passkey signed are covered by it, so adding one doesn't
      // change the number.
      if (!keys || (passkey && certifyingPasskey(device) === passkey)) {
        continue;
      }
      lines.push(
        `device:${device.id}:${keys.identitySigningKey}:${keys.identityDHKey}`,
      );
    }
  }

  return digitGroups(sha512(encoder.encode(lines.join("\n"))), 12);
}

/** A short per-device code, so people can recognise each of their own devices. */
export function deviceFingerprint(device: PublicDeviceInfo) {
  const keys = deviceKeys(device);
  if (!keys) {
    return null;
  }
  const digest = sha512(
    encoder.encode(
      `chat/device-fingerprint/v1\n${keys.identitySigningKey}:${keys.identityDHKey}`,
    ),
  );
  return digitGroups(digest, 4);
}
