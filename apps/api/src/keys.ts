import { decodeBase64 } from "@chat/core/encoding";
import { parseCertificate, verifyCertificate, verifyVouch } from "@chat/core/passkey";
import type {
  ChatDevices,
  DeviceStateResponse,
  KeyBundleResponse,
  OneTimePreKeyInput,
  PublishKeyBundleInput,
  SignedPreKeyInput,
} from "@chat/core/types";
import { verifySignedPreKey } from "@chat/core/x3dh";
import { Hono } from "hono";

import type { Services } from "@/context";
import type { Sql } from "@/db";
import type { DeviceRow, SignedPreKeyRow } from "@/db/rows";
import { areFriends, notifyDevices } from "@/friends";
import { body, type Env, fail, id, limit, requireVerified } from "@/http";

const MAX_KEYS_PER_UPLOAD = 100;

function isKey(value: unknown, length: number): value is string {
  if (typeof value !== "string" || value.length > Math.ceil(length / 3) * 4) {
    return false;
  }
  try {
    return decodeBase64(value).length === length;
  } catch {
    return false;
  }
}

const isKeyId = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0x7fffffff;

/** Refuses to publish a pre-key that senders would have to reject. */
function signedPreKey(value: unknown, identity: { dh: string; signing: string }) {
  const key = (value ?? {}) as Partial<SignedPreKeyInput>;
  if (
    !isKeyId(key.keyId) ||
    !isKey(key.publicKey, 32) ||
    !isKey(key.kemPublicKey, 1184) ||
    !isKey(key.signature, 64) ||
    !verifySignedPreKey(
      decodeBase64(identity.signing),
      decodeBase64(identity.dh),
      decodeBase64(key.publicKey),
      decodeBase64(key.kemPublicKey),
      decodeBase64(key.signature),
    )
  ) {
    fail(400, "Invalid signed pre-key.");
  }
  return key as SignedPreKeyInput;
}

function oneTimeKeys(value: unknown): OneTimePreKeyInput[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_KEYS_PER_UPLOAD ||
    !value.every((key) => isKeyId(key?.keyId) && isKey(key?.publicKey, 32))
  ) {
    fail(400, "Invalid one-time pre-keys.");
  }
  return value;
}

export const toPublicDevice = (device: DeviceRow) => ({
  id: device.id,
  userId: device.user_id,
  publicKey: device.public_key,
  identitySigningPublicKey: device.identity_signing_public_key,
  name: device.name,
  passkeyCertificate: device.passkey_certificate,
});

async function devicesOf(services: Services, userId: number) {
  const rows = await services.db<DeviceRow>`
    SELECT * FROM chat_devices WHERE user_id = ${userId} ORDER BY id
  `;
  return rows.map(toPublicDevice);
}

async function ownDevice(services: Services, userId: number, deviceId: number) {
  const [device] = await services.db<DeviceRow>`
    SELECT * FROM chat_devices WHERE id = ${deviceId} AND user_id = ${userId}
  `;
  return device ?? fail(404, "This device is not registered.");
}

async function activeSignedPreKey(services: Services, deviceId: number) {
  const [key] = await services.db<SignedPreKeyRow>`
    SELECT * FROM chat_device_signed_prekeys
    WHERE device_id = ${deviceId} AND is_active
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return key?.kem_public_key ? key : null;
}

export const keys = new Hono<Env>();

/** What a new device needs in order to be signed by the account's passkey. */
keys.get("/devices", requireVerified, async (c) => {
  const owned = await devicesOf(c.get("services"), c.get("user").id);
  const passkeys = owned
    .map((d) => parseCertificate(d.passkeyCertificate)?.passkeyPublicKey)
    .filter((key): key is string => Boolean(key));
  return c.json({ devices: owned, passkeyPublicKeys: [...new Set(passkeys)] });
});

keys.get("/devices/with/:userId", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const contact = id(c.req.param("userId"));
  if (!(await areFriends(services, me, contact))) {
    fail(403, "You can only message accepted contacts.");
  }
  const [own, theirs] = await Promise.all([devicesOf(services, me), devicesOf(services, contact)]);
  return c.json({ own, contact: theirs } satisfies ChatDevices);
});

keys.post("/devices", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const input = (await body(c)) as Partial<PublishKeyBundleInput>;
  await limit(services, `device:${me}`, 20, 3600);
  const { devicePublicKey, identitySigningPublicKey } = input;
  const name = typeof input.deviceName === "string" ? input.deviceName.trim().slice(0, 100) : "";
  if (!isKey(devicePublicKey, 32) || !isKey(identitySigningPublicKey, 32) || !name) {
    fail(400, "Invalid key bundle.");
  }
  const preKey = signedPreKey(input.signedPreKey, {
    dh: devicePublicKey,
    signing: identitySigningPublicKey,
  });
  const oneTime = oneTimeKeys(input.oneTimePreKeys);

  let passkeyCertificate: string | null = null;
  if (input.passkeyCertificate) {
    // Contacts check this themselves; this only refuses to store junk.
    const serialized = JSON.stringify(input.passkeyCertificate);
    const certificate = parseCertificate(serialized);
    const certified = {
      userId: me,
      identitySigningKey: identitySigningPublicKey,
      identityDHKey: devicePublicKey,
    };
    const origin = services.config.appOrigin;
    if (
      !certificate ||
      !("deviceSignature" in certificate
        ? verifyVouch(certificate, certified)
        : verifyCertificate(certificate, certified, {
            origin,
            rpId: new URL(origin).hostname,
          }))
    ) {
      fail(400, "Invalid passkey signature.");
    }
    passkeyCertificate = serialized;
  }

  const registered = await services.db.transaction(async (sql) => {
    // Nothing before `sync_from` can be for this device: a sender must see the
    // device, which is after this commits, before its message gets an id.
    // Kept when the same keys register again, as they may have been used.
    const [device] = await sql<{ id: number; sync_from: number | null }>`
      INSERT INTO chat_devices AS d
        (user_id, public_key, identity_signing_public_key, name, passkey_certificate, sync_from)
      VALUES
        (${me}, ${devicePublicKey}, ${identitySigningPublicKey}, ${name}, ${passkeyCertificate},
         (SELECT COALESCE(max(id), 0) FROM chat_messages))
      ON CONFLICT (user_id, public_key) DO UPDATE SET
        identity_signing_public_key = excluded.identity_signing_public_key,
        name = excluded.name,
        passkey_certificate = COALESCE(excluded.passkey_certificate, d.passkey_certificate)
      RETURNING id, sync_from
    `;
    await sql`DELETE FROM chat_device_one_time_prekeys WHERE device_id = ${device.id}`;
    await replaceSignedPreKey(sql, device.id, preKey);
    await sql`
      INSERT INTO chat_device_one_time_prekeys (device_id, key_id, public_key)
      SELECT ${device.id}::int, *
      FROM unnest(
        ${oneTime.map((key) => key.keyId)}::int[],
        ${oneTime.map((key) => key.publicKey)}::text[]
      )
    `;
    return { deviceId: device.id, syncFrom: device.sync_from ?? 0 };
  });
  await notifyDevices(services, me);
  return c.json(registered);
});

async function replaceSignedPreKey(sql: Sql, deviceId: number, key: SignedPreKeyInput) {
  await sql`UPDATE chat_device_signed_prekeys SET is_active = false WHERE device_id = ${deviceId}`;
  await sql`
    INSERT INTO chat_device_signed_prekeys
      (device_id, key_id, public_key, kem_public_key, signature)
    VALUES (${deviceId}, ${key.keyId}, ${key.publicKey}, ${key.kemPublicKey}, ${key.signature})
  `;
}

async function addOneTimeKeys(sql: Sql, deviceId: number, batch: OneTimePreKeyInput[]) {
  await sql`
    INSERT INTO chat_device_one_time_prekeys (device_id, key_id, public_key)
    SELECT ${deviceId}::int, *
    FROM unnest(
      ${batch.map((key) => key.keyId)}::int[],
      ${batch.map((key) => key.publicKey)}::text[]
    )
    ON CONFLICT DO NOTHING
  `;
}

keys.delete("/devices/:id", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const device = await ownDevice(services, me, id(c.req.param("id")));
  await services.db`DELETE FROM chat_devices WHERE id = ${device.id}`;
  await notifyDevices(services, me);
  return c.json({ message: "Device removed." });
});

keys.get("/devices/:id/state", requireVerified, async (c) => {
  const services = c.get("services");
  const device = await ownDevice(services, c.get("user").id, id(c.req.param("id")));
  const [key, [{ total }]] = await Promise.all([
    activeSignedPreKey(services, device.id),
    services.db<{ total: number }>`
      SELECT count(*)::int AS total
      FROM chat_device_one_time_prekeys
      WHERE device_id = ${device.id}
    `,
  ]);
  return c.json({
    device: {
      id: device.id,
      publicKey: device.public_key,
      identitySigningPublicKey: device.identity_signing_public_key,
    },
    activeSignedPreKey: key
      ? {
          keyId: key.key_id,
          publicKey: key.public_key,
          kemPublicKey: key.kem_public_key,
          signature: key.signature,
          createdAt: key.created_at.toISOString(),
        }
      : null,
    oneTimePreKeyCount: total,
  } satisfies DeviceStateResponse);
});

/** POST, because it uses up one of the device's one-time keys. */
keys.post("/devices/:id/bundle", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const deviceId = id(c.req.param("id"));
  await limit(services, `bundle:${me}:${deviceId}`, 10, 3600);
  const [device] = await services.db<DeviceRow>`
    SELECT * FROM chat_devices WHERE id = ${deviceId}
  `;
  if (!device || (device.user_id !== me && !(await areFriends(services, me, device.user_id)))) {
    fail(404, "That device is not available.");
  }
  const key = await activeSignedPreKey(services, deviceId);
  if (!key) {
    fail(409, "The other device needs to open the app once to update its keys.");
  }

  const [oneTime] = await services.db<{ key_id: number; public_key: string }>`
    DELETE FROM chat_device_one_time_prekeys
    WHERE id = (
      SELECT id FROM chat_device_one_time_prekeys
      WHERE device_id = ${deviceId}
      ORDER BY id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING key_id, public_key
  `;
  return c.json({
    identityDHKey: device.public_key,
    identitySigningKey: device.identity_signing_public_key,
    signedPreKey: {
      keyId: key.key_id,
      publicKey: key.public_key,
      kemPublicKey: key.kem_public_key,
      signature: key.signature,
    },
    ...(oneTime
      ? {
          oneTimePreKey: {
            keyId: oneTime.key_id,
            publicKey: oneTime.public_key,
          },
        }
      : {}),
  } satisfies KeyBundleResponse);
});

keys.post("/devices/:id/one-time-keys", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const device = await ownDevice(services, me, id(c.req.param("id")));
  await limit(services, `opk:${me}`, 60, 3600);
  const batch = oneTimeKeys((await body(c)).keys);
  await addOneTimeKeys(services.db, device.id, batch);
  return c.json({ message: "Keys stored." });
});

keys.post("/devices/:id/signed-pre-key", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const device = await ownDevice(services, me, id(c.req.param("id")));
  await limit(services, `spk:${me}`, 60, 3600);
  const key = signedPreKey(await body(c), {
    dh: device.public_key,
    signing: device.identity_signing_public_key,
  });
  await services.db.transaction((sql) => replaceSignedPreKey(sql, device.id, key));
  return c.json({ message: "Key rotated." });
});
