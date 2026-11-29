// Two complete clients, each with its own storage, against the real API.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { createServer } from "@/test/harness";

let s: Awaited<ReturnType<typeof createServer>>;
type Member = Awaited<ReturnType<typeof s.member>>;

beforeEach(async () => {
  s = await createServer();
});

async function client(member: Member) {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  const engine = await import("@chat/core/engine");
  const { sessionStore } = await import("@chat/core/session-store");
  const { cryptoStore, getCryptoDB } = await import("@chat/core/crypto-store");
  const { trustStore, loadTrustContext } =
    await import("@chat/core/trust-store");
  const { ApiError } = await import("@chat/core/types");
  const P = await import("@chat/core/primitives");
  const { encodeBase64 } = await import("@chat/core/encoding");
  await getCryptoDB();

  const net = { down: false, dropReply: false };
  const call = async (method: string, path: string, data?: unknown) => {
    if (net.down) throw new ApiError(0, "offline");
    const r = await member.call(method, path, data);
    if (net.dropReply) throw new ApiError(0, "reply lost");
    if (r.status >= 400) throw new ApiError(r.status, r.data.error);
    return r.data;
  };
  engine.configureTransport({
    fetchKeyBundle: (id) => call("POST", `/devices/${id}/bundle`, {}),
    getChatDevices: (id) => call("GET", `/devices/with/${id}`),
    getDeviceState: (id) => call("GET", `/devices/${id}/state`),
    addOneTimePreKeys: (id, keys) =>
      call("POST", `/devices/${id}/one-time-keys`, { keys }),
    rotateSignedPreKey: (id, key) =>
      call("POST", `/devices/${id}/signed-pre-key`, key),
    sendMessage: (input) => call("POST", "/messages", input),
    syncMessages: (after) => call("GET", `/messages/sync?after=${after}`),
  });

  const signing = P.generateEd25519KeyPair();
  const dh = P.generateX25519KeyPair();
  const spk = {
    id: engine.generateKeyId(),
    pair: P.generateX25519KeyPair(),
    kem: P.generateKemKeyPair(),
  };
  const signature = engine.signSignedPreKey(
    signing.privateKey,
    dh.publicKey,
    spk.pair.publicKey,
    spk.kem.publicKey,
  );
  const opks = engine.generateOneTimePreKeyBatch();
  await sessionStore.saveIdentityKeys(signing, dh);
  await sessionStore.saveSignedPreKey(spk.id, spk.pair, spk.kem, signature);
  await sessionStore.saveOneTimePreKeys(opks);
  const { deviceId } = await call("POST", "/devices", {
    devicePublicKey: encodeBase64(dh.publicKey),
    identitySigningPublicKey: encodeBase64(signing.publicKey),
    deviceName: "test",
    signedPreKey: {
      keyId: spk.id,
      publicKey: encodeBase64(spk.pair.publicKey),
      kemPublicKey: encodeBase64(spk.kem.publicKey),
      signature: encodeBase64(signature),
    },
    oneTimePreKeys: opks.map((k) => ({
      keyId: k.id,
      publicKey: encodeBase64(k.keyPair.publicKey),
    })),
  });
  await cryptoStore.saveDeviceId(String(deviceId));

  const me = member.user.id;
  const queue = (to: Member, body: string) =>
    engine.queueMessage(to.user, me, body);
  return {
    net,
    engine,
    sessionStore,
    trustStore,
    loadTrustContext,
    deviceId,
    queue,
    flush: engine.flushOutbox,
    send: async (to: Member, body: string) => {
      await queue(to, body);
      return engine.flushOutbox();
    },
    sync: () => engine.syncMessages(me),
    read: async (
      contact: Member,
      change = (m: any) => m,
    ): Promise<string[]> => {
      const out: any[] = [];
      let before = "";
      for (;;) {
        const page = (
          await member.get(`/messages?with=${contact.user.id}${before}`)
        ).data;
        out.unshift(...page.messages);
        if (!page.hasMore) break;
        before = `&before=${page.messages[0].id}`;
      }
      const texts = [];
      for (const message of out.map(change)) {
        texts.push(
          await engine
            .decryptConversationMessage({
              message,
              currentUserId: me,
              contactId: contact.user.id,
            })
            .then(
              (r) => r.plaintext,
              (e) => `!${e.reason}`,
            ),
        );
      }
      return texts;
    },
  };
}

async function pair() {
  const [a, b] = [await s.member("alice"), await s.member("bob")];
  await s.befriend(a, b);
  return { a, b, A: await client(a), B: await client(b) };
}

it("holds a conversation both can read, and the server can't", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "hello");
  await B.sync();
  await B.send(a, "hi back");
  await A.sync();
  await A.send(b, "third");
  await B.sync();
  const all = ["hello", "hi back", "third"];
  const [friend] = (await a.get("/friends")).data;
  expect(friend.lastMessage.senderId).toBe(a.user.id);
  expect(await A.read(b)).toEqual(all);
  expect(await B.read(a)).toEqual(all);
  const { rows } = await s.pg.query<{ content: string }>(
    "SELECT content FROM chat_messages",
  );
  for (const { content } of rows) {
    expect(content).not.toMatch(/hello|hi back|third/);
  }
});

it("heals when both start the chat at once", async () => {
  const { a, b, A, B } = await pair();
  await Promise.all([A.send(b, "from a"), B.send(a, "from b")]);
  await A.sync();
  await B.sync();
  await A.send(b, "again");
  await B.sync();
  expect((await B.read(a)).sort()).toEqual(["again", "from a", "from b"]);
  expect((await A.read(b)).sort()).toEqual(["again", "from a", "from b"]);
});

it("sends only ids over realtime", async () => {
  const { b, A } = await pair();
  s.events.length = 0;
  await A.send(b, "x".repeat(16_000));
  const sent = s.events.filter((e) => e.event === "message");
  expect(sent).toHaveLength(2);
  for (const event of sent) {
    expect(JSON.stringify(event).length).toBeLessThan(300);
  }
});

it("reads 300 messages that piled up, in order", async () => {
  const { a, b, A, B } = await pair();
  const expected: string[] = [];
  for (let i = 0; i < 300; i++) {
    expected.push(`m${i}`);
    await A.queue(b, `m${i}`);
  }
  // Past the send limit, so let the window roll over as it would in time.
  for (let sent = 0; sent < 300;) {
    await s.pg.query("DELETE FROM chat_rate_limits");
    sent += (await A.flush()).sent.length;
  }
  expect((await B.sync()).length).toBe(300);
  expect(await B.read(a)).toEqual(expected);
}, 120_000);

it("keeps a message through an outage and sends it once", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "first");
  await A.queue(b, "kept");
  A.net.down = true;
  expect((await A.flush()).sent).toHaveLength(0);
  A.net.down = false;
  // Stored by the server, but the answer never arrives.
  A.net.dropReply = true;
  expect((await A.flush()).sent).toHaveLength(0);
  A.net.dropReply = false;
  expect((await A.flush()).sent).toHaveLength(1);
  await B.sync();
  expect(await B.read(a)).toEqual(["first", "kept"]);
  expect(await A.read(b)).toEqual(["first", "kept"]);
  expect(await A.sessionStore.listOutbox()).toHaveLength(0);
});

it("does not skip past messages when the connection drops mid-sync", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "one");
  B.net.down = true;
  await expect(B.sync()).rejects.toThrow();
  B.net.down = false;
  expect(await B.sync()).toHaveLength(1);
  expect(await B.read(a)).toEqual(["one"]);
});

it("detects a server that changes who or what a message is", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "real");
  // Before it has ever been decrypted.
  const id = "00000000-0000-4000-8000-000000000000";
  expect(await B.read(a, (m) => ({ ...m, clientMessageId: id }))).toEqual([
    "!failed",
  ]);
  expect(await B.read(a, (m) => ({ ...m, recipientId: 999 }))).toEqual([
    "!failed",
  ]);
  expect(await B.read(a)).toEqual(["real"]);
  // And afterwards, when the text is in local history.
  expect(await B.read(a, (m) => ({ ...m, content: "{}" }))).toEqual([
    "!not-encrypted",
  ]);
  expect(
    await B.read(a, (m) => ({
      ...m,
      senderId: b.user.id,
      recipientId: a.user.id,
    })),
  ).not.toEqual(["real"]);
});

it("never sends to a device injected after first contact", async () => {
  const { b, A, B } = await pair();
  await A.send(b, "one");
  const ghost = await client(b);
  await A.send(b, "two");
  const { rows } = await s.pg.query<{ content: string }>(
    "SELECT content FROM chat_messages ORDER BY id",
  );
  for (const { content } of rows) {
    expect(Object.keys(JSON.parse(content).recipients)).toEqual([
      String(B.deviceId),
    ]);
  }
  expect(ghost.deviceId).not.toBe(B.deviceId);
});

it("does not show messages from a device it hasn't approved", async () => {
  const { a, b, A } = await pair();
  await A.send(b, "one");
  const second = await client(b);
  await second.send(a, "from new device");
  await A.sync();
  expect((await A.read(b)).at(-1)).toBe("!untrusted-sender");
  const devices = (await a.get(`/devices/with/${b.user.id}`)).data.contact;
  await A.trustStore.acceptWithoutVerifying(b.user.id, devices);
  expect((await A.read(b)).at(-1)).toBe("from new device");
});

it("hands out each one-time key once, then still works without", async () => {
  const { a, B } = await pair();
  const seen = new Set<number>();
  for (let i = 0; i < 22; i++) {
    await s.pg.query("DELETE FROM chat_rate_limits");
    const { data, status } = await a.post(`/devices/${B.deviceId}/bundle`);
    expect(status).toBe(200);
    if (data.oneTimePreKey) seen.add(data.oneTimePreKey.keyId);
  }
  expect(seen.size).toBe(20);
});

it("refuses payloads for strangers' devices and from removed ones", async () => {
  const { b, A } = await pair();
  const record = await A.queue(b, "x");
  const { input } = record;
  const bad = {
    ...input,
    payload: {
      ...input.payload,
      recipients: { 9999: Object.values(input.payload.recipients)[0] },
    },
  };
  const a = (await A.flush()).sent[0];
  expect(a).toBeDefined();
  await s.pg.query("DELETE FROM chat_messages");
  const alice = s.browser();
  await alice.post("/auth/login", {
    email: "alice@example.com",
    password: "pw-alice-12345",
  });
  expect((await alice.post("/messages", bad)).status).toBe(400);
  expect((await alice.call("DELETE", `/devices/${A.deviceId}`)).status).toBe(
    200,
  );
  expect((await alice.post("/messages", input)).status).toBe(403);
});
