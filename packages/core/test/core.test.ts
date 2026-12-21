import "fake-indexeddb/auto";
import { encodeBase64 } from "@chat/core/encoding";
import { messageDigest, openEnvelope, sealEnvelope } from "@chat/core/envelope";
import { generateEd25519KeyPair, generateX25519KeyPair } from "@chat/core/primitives";
import type { PublicDeviceInfo } from "@chat/core/types";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const device = (id: number, userId: number) => ({
  id,
  userId,
  name: `d${id}`,
  publicKey: encodeBase64(generateX25519KeyPair().publicKey),
  identitySigningPublicKey: encodeBase64(generateEd25519KeyPair().publicKey),
});

async function load() {
  return {
    ratchet: await import("@chat/core/double-ratchet"),
    trust: await import("@chat/core/trust-store"),
    safety: await import("@chat/core/safety-number"),
    sessions: (await import("@chat/core/session-store")).sessionStore,
    passkey: await import("@chat/core/passkey"),
  };
}

beforeEach(() => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
});

describe("ratchet", () => {
  it("handles reordering, replay and tampering", async () => {
    const { ratchet } = await load();
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const pair = generateX25519KeyPair();
    const binding = {
      associatedData: new Uint8Array(64),
      remoteIdentityDHKey: new Uint8Array(32),
      handshakeEphemeralKey: new Uint8Array(32),
    };
    let a = await ratchet.initRatchetAsInitiator(secret, pair.publicKey, 2, binding);
    let b = ratchet.initRatchetAsResponder(secret, pair, 1, binding);
    const sent = [];
    for (let i = 0; i < 6; i++) {
      const result = await ratchet.ratchetEncrypt(a, new Uint8Array([i]));
      a = result.session;
      sent.push(result.envelope);
    }
    for (const i of [5, 0, 3, 1, 4, 2]) {
      const bad = { ...sent[i], ciphertext: sent[i].ciphertext.slice() };
      bad.ciphertext[0] ^= 1;
      await expect(ratchet.ratchetDecrypt(b, bad)).rejects.toThrow();
      const result = await ratchet.ratchetDecrypt(b, sent[i]);
      b = result.session;
      expect(result.plaintext).toEqual(new Uint8Array([i]));
      await expect(ratchet.ratchetDecrypt(b, sent[i])).rejects.toThrow();
    }
  });
});

describe("envelope", () => {
  const envelope = { id: "x", from: 1, to: 2, sentAt: 5, body: "héllo" };
  const message = { senderId: 1, recipientId: 2, clientMessageId: "x" };
  it("round-trips, padded to 256 bytes", () => {
    const sealed = sealEnvelope(envelope);
    expect(sealed.length % 256).toBe(0);
    expect(openEnvelope(sealed, message)).toEqual({ body: "héllo", sentAt: 5 });
  });
  it.each([
    { ...message, recipientId: 3 },
    { ...message, senderId: 3 },
    { ...message, clientMessageId: "y" },
    { ...message, clientMessageId: null },
  ])("refuses to be shown as %j", (other) => {
    expect(() => openEnvelope(sealEnvelope(envelope), other)).toThrow();
  });
  it("still reads text from older clients", () => {
    const old = new TextEncoder().encode("hi");
    expect(openEnvelope(old, message).body).toBe("hi");
  });
});

describe("trust", () => {
  it("does not trust a device that appears after first use", async () => {
    const { trust } = await load();
    const real = device(1, 7);
    const ghost = device(2, 7);
    await trust.trustStore.trustOnFirstUse(7, [real]);
    await trust.trustStore.trustOnFirstUse(7, [real, ghost]);
    const context = await trust.loadTrustContext();
    expect(trust.trustStateFor(real, context)).toBe("trusted");
    expect(trust.trustStateFor(ghost, context)).toBe("new");
  });

  it("notifies only after a trust write commits", async () => {
    const { trust } = await load();
    const changed = vi.fn<(userIds: ReadonlySet<number>) => void>();
    const unsubscribe = trust.onTrustChanged(changed);
    const contact = device(4, 7);
    await trust.trustStore.trustOnFirstUse(7, [contact]);
    expect(changed).toHaveBeenCalledExactlyOnceWith(new Set([7]));
    expect((await trust.loadTrustContext()).pins.has(4)).toBe(true);
    await trust.trustStore.trustOnFirstUse(7, [contact]);
    expect(changed).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("takes a later passkey only from a device it already trusts", async () => {
    const { trust, passkey } = await load();
    const { p256 } = await import("@noble/curves/nist.js");
    const { concat } = await import("@chat/core/primitives");
    const { decodeBase64 } = await import("@chat/core/encoding");
    const prefix = decodeBase64("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgA=");
    const spki = () =>
      encodeBase64(
        concat(prefix.slice(0, 26), p256.getPublicKey(p256.utils.randomSecretKey(), false)),
      );
    const make = (id: number) => {
      const signing = generateEd25519KeyPair();
      const info = device(id, 7);
      info.identitySigningPublicKey = encodeBase64(signing.publicKey);
      const vouched = (key: string) => ({
        ...info,
        passkeyCertificate: JSON.stringify(
          passkey.vouchForPasskey(
            {
              userId: 7,
              identitySigningKey: info.identitySigningPublicKey,
              identityDHKey: info.publicKey,
            },
            signing.privateKey,
            key,
          ),
        ),
      });
      return { info, vouched };
    };
    const real = make(5);
    const ghost = make(2);
    const store = trust.trustStore;
    await store.trustOnFirstUse(7, [real.info]);
    await store.trustOnFirstUse(7, [real.info, ghost.vouched(spki())]);
    let context = await trust.loadTrustContext();
    expect(context.passkeys.has(7)).toBe(false);
    expect(context.pins.has(2)).toBe(false);

    const genuine = spki();
    await store.trustOnFirstUse(7, [real.vouched(genuine)]);
    context = await trust.loadTrustContext();
    expect(context.passkeys.get(7)?.publicKey).toBe(genuine);
  });

  it("gives different safety numbers when a device was injected", async () => {
    const { trust, safety } = await load();
    const alice = device(1, 5);
    const ghost = device(2, 5);
    const bob = device(3, 8);
    const context = (own: PublicDeviceInfo, id: number) => ({
      passkeys: new Map(),
      pins: new Map(),
      ownDeviceId: id,
      ownIdentity: {
        identitySigningKey: own.identitySigningPublicKey,
        identityDHKey: own.publicKey,
      },
    });
    const number = (
      mine: PublicDeviceInfo,
      other: number,
      own: PublicDeviceInfo[],
      contact: PublicDeviceInfo[],
    ) => {
      const parties = safety.safetyNumberParties(
        mine.userId,
        other,
        { own, contact },
        context(mine, mine.id),
      );
      return safety.generateSafetyNumber(parties.own, parties.contact);
    };
    expect(number(alice, 8, [alice], [bob])).toBe(number(bob, 5, [bob], [alice]));
    // The server shows the same invented device to both of them.
    expect(number(alice, 8, [alice, ghost], [bob])).not.toBe(number(bob, 5, [bob], [alice, ghost]));
    void trust;
  });
});

describe("local history", () => {
  const message = { senderId: 1, recipientId: 2, content: "c" };
  const state = { sessions: [], usedHandshakes: [] };
  it("shows text only for the message it belongs to", async () => {
    const { sessions } = await load();
    const digest = messageDigest(message);
    const commit = (text: string, d: string) =>
      sessions.commitDecryptions({
        ownDeviceId: 1,
        states: new Map([[9, state]]),
        cached: [{ messageId: 123, entry: { plaintext: text, digest: d, sentAt: null } }],
        consumedOneTimePreKeyIds: [],
        pins: [],
      });
    await commit("secret", digest);
    const other = messageDigest({ ...message, senderId: 99 });
    expect(await sessions.getCachedMessage(123, 1, other)).toBeNull();
    await expect(commit("replaced", other)).rejects.toThrow();
    expect((await sessions.getCachedMessage(123, 1, digest))?.plaintext).toBe("secret");
  });

  it("only reads authenticated, account-matching history before sync", async () => {
    const { sessions } = await load();
    const { cryptoStore, getCryptoDB } = await import("@chat/core/crypto-store");
    const { readCachedConversationMessages } = await import("@chat/core/engine");
    await cryptoStore.saveDeviceId("1");
    const saved = { ...message, id: 123, clientMessageId: null, createdAt: "" };
    await sessions.commitDecryptions({
      ownDeviceId: 1,
      states: new Map(),
      cached: [
        {
          messageId: saved.id,
          entry: { plaintext: "secret", digest: messageDigest(saved), sentAt: 5 },
        },
      ],
      consumedOneTimePreKeyIds: [],
      pins: [],
    });
    const db = await getCryptoDB();
    const tx = db.transaction("message-cache", "readwrite");
    tx.objectStore("message-cache").put({
      id: "1:5",
      messageId: 5,
      deviceId: 1,
      plaintext: "legacy",
      updatedAt: 0,
    });
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    const input = { currentUserId: 1, contactId: 2, message: saved };
    expect(
      await readCachedConversationMessages([
        input,
        { ...input, message: { ...saved, content: "altered" } },
        { ...input, currentUserId: 3 },
        { ...input, message: { ...saved, id: 5 } },
      ]),
    ).toEqual([{ ok: true, plaintext: "secret", sentAt: 5 }, undefined, undefined, undefined]);
    expect((await sessions.getCachedRecords([5], 1)).get(5)?.digest).toBeUndefined();
  });

  it("keeps history from before the upgrade, then binds it", async () => {
    const { sessions } = await load();
    const { getCryptoDB } = await import("@chat/core/crypto-store");
    const db = await getCryptoDB();
    const tx = db.transaction("message-cache", "readwrite");
    tx.objectStore("message-cache").put({
      id: "1:5",
      messageId: 5,
      deviceId: 1,
      plaintext: "old",
      updatedAt: 0,
    });
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    const digest = messageDigest(message);
    expect((await sessions.getCachedMessage(5, 1, digest))?.plaintext).toBe("old");
    expect(await sessions.getCachedMessage(5, 1, "other")).toBeNull();
  });

  it("saves nothing if a pin it relied on changed meanwhile", async () => {
    const { sessions, trust } = await load();
    const contact = device(4, 7);
    await trust.trustStore.trustOnFirstUse(7, [contact]);
    const pin = (await trust.loadTrustContext()).pins.get(4)!;
    // Another tab accepts different keys for the device.
    const replaced = { ...contact, publicKey: encodeBase64(generateX25519KeyPair().publicKey) };
    await trust.trustStore.acceptWithoutVerifying(7, [replaced]);
    const commit = sessions.commitDecryptions({
      ownDeviceId: 1,
      states: new Map([[4, state]]),
      cached: [{ messageId: 9, entry: { plaintext: "x", digest: "d", sentAt: null } }],
      consumedOneTimePreKeyIds: [],
      pins: [pin],
    });
    await expect(commit).rejects.toThrow();
    expect(await sessions.getCachedMessage(9, 1, "d")).toBeNull();
  });
});

describe("x25519", () => {
  it("gives the RFC 7748 answer and refuses a low-order key", async () => {
    const { x25519DH } = await import("@chat/core/primitives");
    const hex = (h: string) => Uint8Array.from(h.match(/../g)!, (b) => parseInt(b, 16));
    expect(
      await x25519DH(
        hex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"),
        hex("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"),
      ),
    ).toEqual(hex("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"));
    await expect(x25519DH(new Uint8Array(32).fill(1), new Uint8Array(32))).rejects.toThrow();
  });
});
