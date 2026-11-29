import { sha512 } from "@noble/hashes/sha2.js";
import { deviceKeys } from "./crypto/trust-store";
import type { PublicDeviceInfo } from "./safe-user";

const encoder = new TextEncoder();

export interface SafetyNumberParty {
  userId: number;
  devices: PublicDeviceInfo[];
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
 * A 60-digit number covering both users and both identity keys (Ed25519 and
 * X25519) of every one of their devices. If two people read out the same
 * number, they are looking at exactly the same set of devices and keys.
 */
export function generateSafetyNumber(
  partyA: SafetyNumberParty,
  partyB: SafetyNumberParty,
) {
  const lines = ["chat/safety-number/v1"];
  for (const party of [partyA, partyB].sort((a, b) => a.userId - b.userId)) {
    lines.push(`user:${party.userId}`);
    for (const device of capableDevices(party.devices)) {
      const keys = deviceKeys(device);
      if (!keys) {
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
