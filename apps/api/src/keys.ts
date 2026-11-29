import { decodeBase64 } from "@chat/core/encoding";
import {
  parseCertificate,
  verifyCertificate,
  verifyVouch,
} from "@chat/core/passkey";
import type {
  ChatDevices,
  DeviceStateResponse,
  KeyBundleResponse,
  OneTimePreKeyInput,
  PublicDeviceInfo,
  PublishKeyBundleInput,
  SignedPreKeyInput,
} from "@chat/core/types";
import { verifySignedPreKey } from "@chat/core/x3dh";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Services } from "./context";
import {
  type Device,
  devices,
  oneTimePreKeys,
  signedPreKeys,
} from "./db/schema";
import { areFriends } from "./friends";
import { body, type Env, fail, id, limit, requireVerified } from "./http";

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
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 0x7fffffff;

/** Refuses to publish a pre-key that senders would have to reject. */
function signedPreKey(
  value: unknown,
  identity: { dh: string; signing: string },
): SignedPreKeyInput {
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

export const toPublicDevice = (device: Device): PublicDeviceInfo => ({
  id: device.id,
  userId: device.userId,
  publicKey: device.publicKey,
  identitySigningPublicKey: device.identitySigningPublicKey,
  name: device.name,
  passkeyCertificate: device.passkeyCertificate,
});

async function devicesOf(services: Services, userId: number) {
  const rows = await services.db
    .select()
    .from(devices)
    .where(eq(devices.userId, userId))
    .orderBy(devices.id);
  return rows.map(toPublicDevice);
}

async function ownDevice(services: Services, userId: number, deviceId: number) {
  const [device] = await services.db
    .select()
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.userId, userId)));
  return device ?? fail(404, "This device is not registered.");
}

async function activeSignedPreKey(services: Services, deviceId: number) {
  const [key] = await services.db
    .select()
    .from(signedPreKeys)
    .where(
      and(
        eq(signedPreKeys.deviceId, deviceId),
        eq(signedPreKeys.isActive, true),
      ),
    )
    .orderBy(desc(signedPreKeys.createdAt))
    .limit(1);
  return key?.kemPublicKey ? key : null;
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
  const [own, theirs] = await Promise.all([
    devicesOf(services, me),
    devicesOf(services, contact),
  ]);
  return c.json({ own, contact: theirs } satisfies ChatDevices);
});

keys.post("/devices", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const input = (await body(c)) as Partial<PublishKeyBundleInput>;
  await limit(services, `device:${me}`, 20, 3600);
  const { devicePublicKey, identitySigningPublicKey } = input;
  const name =
    typeof input.deviceName === "string"
      ? input.deviceName.trim().slice(0, 100)
      : "";
  if (
    !isKey(devicePublicKey, 32) ||
    !isKey(identitySigningPublicKey, 32) ||
    !name
  ) {
    fail(400, "Invalid key bundle.");
  }
  const preKey = signedPreKey(input.signedPreKey, {
    dh: devicePublicKey,
    signing: identitySigningPublicKey,
  });
  const oneTime = oneTimeKeys(input.oneTimePreKeys);

  let passkeyCertificate: string | undefined;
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

  const deviceId = await services.db.transaction(async (tx) => {
    const [device] = await tx
      .insert(devices)
      .values({
        userId: me,
        publicKey: devicePublicKey,
        identitySigningPublicKey,
        name,
        passkeyCertificate,
      })
      .onConflictDoUpdate({
        target: [devices.userId, devices.publicKey],
        set: {
          identitySigningPublicKey,
          name,
          ...(passkeyCertificate ? { passkeyCertificate } : {}),
        },
      })
      .returning({ id: devices.id });

    await tx
      .update(signedPreKeys)
      .set({ isActive: false })
      .where(eq(signedPreKeys.deviceId, device.id));
    await tx
      .delete(oneTimePreKeys)
      .where(eq(oneTimePreKeys.deviceId, device.id));
    await tx
      .insert(signedPreKeys)
      .values({ ...preKeyRow(preKey), deviceId: device.id });
    await tx
      .insert(oneTimePreKeys)
      .values(oneTime.map((key) => oneTimeRow(device.id, key)));
    return device.id;
  });
  return c.json({ deviceId });
});

const preKeyRow = (key: SignedPreKeyInput) => ({
  keyId: key.keyId,
  publicKey: key.publicKey,
  kemPublicKey: key.kemPublicKey,
  signature: key.signature,
  isActive: true,
});

const oneTimeRow = (deviceId: number, key: OneTimePreKeyInput) => ({
  deviceId,
  keyId: key.keyId,
  publicKey: key.publicKey,
});

keys.delete("/devices/:id", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const device = await ownDevice(services, me, id(c.req.param("id")));
  await services.db.delete(devices).where(eq(devices.id, device.id));
  return c.json({ message: "Device removed." });
});

keys.get("/devices/:id/state", requireVerified, async (c) => {
  const services = c.get("services");
  const device = await ownDevice(
    services,
    c.get("user").id,
    id(c.req.param("id")),
  );
  const [key, [{ total }]] = await Promise.all([
    activeSignedPreKey(services, device.id),
    services.db
      .select({ total: count() })
      .from(oneTimePreKeys)
      .where(eq(oneTimePreKeys.deviceId, device.id)),
  ]);
  return c.json({
    device: {
      id: device.id,
      publicKey: device.publicKey,
      identitySigningPublicKey: device.identitySigningPublicKey,
    },
    activeSignedPreKey: key
      ? {
          keyId: key.keyId,
          publicKey: key.publicKey,
          kemPublicKey: key.kemPublicKey,
          signature: key.signature,
          createdAt: key.createdAt.toISOString(),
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
  const [device] = await services.db
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId));
  if (
    !device ||
    (device.userId !== me && !(await areFriends(services, me, device.userId)))
  ) {
    fail(404, "That device is not available.");
  }
  const key = await activeSignedPreKey(services, deviceId);
  if (!key) {
    fail(
      409,
      "The other device needs to open the app once to update its keys.",
    );
  }

  const [oneTime] = await services.db
    .delete(oneTimePreKeys)
    .where(
      eq(
        oneTimePreKeys.id,
        sql`(SELECT id FROM chat_device_one_time_prekeys WHERE device_id = ${deviceId} ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)`,
      ),
    )
    .returning();
  return c.json({
    identityDHKey: device.publicKey,
    identitySigningKey: device.identitySigningPublicKey,
    signedPreKey: {
      keyId: key.keyId,
      publicKey: key.publicKey,
      kemPublicKey: key.kemPublicKey,
      signature: key.signature,
    },
    ...(oneTime
      ? {
          oneTimePreKey: {
            keyId: oneTime.keyId,
            publicKey: oneTime.publicKey,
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
  await services.db
    .insert(oneTimePreKeys)
    .values(batch.map((key) => oneTimeRow(device.id, key)))
    .onConflictDoNothing();
  return c.json({ message: "Keys stored." });
});

keys.post("/devices/:id/signed-pre-key", requireVerified, async (c) => {
  const services = c.get("services");
  const me = c.get("user").id;
  const device = await ownDevice(services, me, id(c.req.param("id")));
  await limit(services, `spk:${me}`, 60, 3600);
  const key = signedPreKey(await body(c), {
    dh: device.publicKey,
    signing: device.identitySigningPublicKey,
  });
  await services.db.transaction(async (tx) => {
    await tx
      .update(signedPreKeys)
      .set({ isActive: false })
      .where(eq(signedPreKeys.deviceId, device.id));
    await tx
      .insert(signedPreKeys)
      .values({ ...preKeyRow(key), deviceId: device.id });
  });
  return c.json({ message: "Key rotated." });
});
