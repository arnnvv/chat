// Two complete clients, each with its own storage, against the real API.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";

import { APP, createServer } from "@/test/harness";

let s: Awaited<ReturnType<typeof createServer>>;
type Member = Awaited<ReturnType<typeof s.member>>;

beforeEach(async () => {
  s = await createServer();
});

async function client(member: Member, { duplicatePreKey = false } = {}) {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  const engine = await import("@chat/core/engine");
  const { sessionStore } = await import("@chat/core/session-store");
  const { cryptoStore, getCryptoDB } = await import("@chat/core/crypto-store");
  const { trustStore, loadTrustContext } = await import("@chat/core/trust-store");
  const { ApiError } = await import("@chat/core/types");
  const P = await import("@chat/core/primitives");
  const { encodeBase64 } = await import("@chat/core/encoding");
  await getCryptoDB();

  const net = { down: false, dropReply: false, noBatch: false, calls: [] as string[] };
  const call = async (method: string, path: string, data?: unknown) => {
    net.calls.push(`${method} ${path}`);
    if (net.down) throw new ApiError(0, "offline");
    if (net.noBatch && path === "/messages/batch") throw new ApiError(404, "Not found.");
    const r = await member.call(method, path, data);
    if (net.dropReply) throw new ApiError(0, "reply lost");
    if (r.status >= 400) throw new ApiError(r.status, r.data.error);
    return r.data;
  };
  engine.configureTransport({
    fetchKeyBundle: (id) => call("POST", `/devices/${id}/bundle`, {}),
    getChatDevices: (id) => call("GET", `/devices/with/${id}`),
    getDeviceState: (id) => call("GET", `/devices/${id}/state`),
    addOneTimePreKeys: (id, keys) => call("POST", `/devices/${id}/one-time-keys`, { keys }),
    rotateSignedPreKey: (id, key) => call("POST", `/devices/${id}/signed-pre-key`, key),
    sendMessage: (input) => call("POST", "/messages", input),
    sendMessages: (inputs) => call("POST", "/messages/batch", { messages: inputs }),
    syncMessages: (after, except) =>
      call("GET", `/messages/sync?after=${after}${except ? `&except=${except}` : ""}`),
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
  const registrationKeys = duplicatePreKey ? [...opks, opks[0]] : opks;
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
    oneTimePreKeys: registrationKeys.map((k) => ({
      keyId: k.id,
      publicKey: encodeBase64(k.keyPair.publicKey),
    })),
  });
  await cryptoStore.saveDeviceId(String(deviceId));

  const me = member.user.id;
  const queue = (to: Member, body: string) => engine.queueMessage(to.user, me, body);
  return {
    net,
    engine,
    sessionStore,
    getCryptoDB,
    trustStore,
    loadTrustContext,
    deviceId,
    queue,
    flush: engine.flushOutbox,
    send: async (to: Member, body: string) => {
      await queue(to, body);
      return engine.flushOutbox();
    },
    cryptoStore,
    sync: async (options?: Parameters<typeof engine.syncMessages>[1]) =>
      (await engine.syncMessages(me, options)).fresh,
    syncFully: (options?: Parameters<typeof engine.syncMessages>[1]) =>
      engine.syncMessages(me, options),
    read: async (contact: Member, change = (m: any) => m) => {
      const out: any[] = [];
      let before = "";
      for (;;) {
        const page = (await member.get(`/messages?with=${contact.user.id}${before}`)).data;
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

it("rolls back device registration when one-time prekey IDs are duplicated", async () => {
  const member = await s.member("alice");
  await expect(client(member, { duplicatePreKey: true })).rejects.toMatchObject({ status: 500 });
  expect((await member.get("/devices")).data.devices).toEqual([]);
});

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
  const { rows } = await s.pg.query<{ content: string }>("SELECT content FROM chat_messages");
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

it("sends a burst in one request and three database queries, with individual realtime events", async () => {
  const { a, b, A, B } = await pair();
  const expected = Array.from({ length: 8 }, (_, i) => `burst-${i}`);
  for (const body of expected) await A.queue(b, body);
  A.net.calls.length = 0;
  s.events.length = 0;
  const queries = vi.spyOn(s.services, "db");
  const publish = vi.spyOn(s.services, "publishBatch");
  const sent = await A.flush();
  expect(sent.sent.map(({ record }) => record.plaintext)).toEqual(expected);
  expect(A.net.calls).toEqual(["POST /messages/batch"]);
  expect(queries).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenCalledTimes(2);
  queries.mockRestore();
  publish.mockRestore();
  expect(s.events.filter(({ event }) => event === "message")).toHaveLength(16);
  await B.sync();
  expect(await B.read(a)).toEqual(expected);
});

it("retries a lost burst reply without storing or notifying twice", async () => {
  const { a, b, A, B } = await pair();
  const expected = ["one", "two", "three"];
  for (const body of expected) await A.queue(b, body);
  s.events.length = 0;
  A.net.dropReply = true;
  expect((await A.flush()).sent).toHaveLength(0);
  expect(await A.sessionStore.listOutbox()).toHaveLength(3);
  A.net.dropReply = false;
  expect((await A.flush()).sent).toHaveLength(3);
  expect(await A.sessionStore.listOutbox()).toHaveLength(0);
  expect(s.events.filter(({ event }) => event === "message")).toHaveLength(6);
  await B.sync();
  expect(await B.read(a)).toEqual(expected);
});

it.each([false, true])(
  "keeps the unsent suffix and clears its echo markers (old API: %s)",
  async (noBatch) => {
    const { a, b, A, B } = await pair();
    A.net.noBatch = noBatch;
    const records = [];
    for (const body of ["one", "two", "three"]) records.push(await A.queue(b, body));
    await s.pg.query(
      "INSERT INTO chat_rate_limits (key, count, reset_at) VALUES ($1, 119, now() + interval '60 seconds')",
      [`send:${a.user.id}`],
    );
    const markers = new Set<string>();
    const sent = await A.flush(
      (id) => markers.add(id),
      undefined,
      (id) => markers.delete(id),
    );
    expect(sent.sent.map(({ record }) => record.plaintext)).toEqual(["one"]);
    expect([...markers]).toEqual([records[0].id]);
    expect((await A.sessionStore.listOutbox()).map(({ plaintext }) => plaintext)).toEqual([
      "two",
      "three",
    ]);
    await s.pg.query("DELETE FROM chat_rate_limits");
    expect((await A.flush()).sent).toHaveLength(2);
    await B.sync();
    expect(await B.read(a)).toEqual(["one", "two", "three"]);
  },
);

it("rejects an unauthorized recipient inside a batch without dropping its valid neighbors", async () => {
  const { a, b, A, B } = await pair();
  const first = await A.queue(b, "first");
  const bad = await A.queue(b, "not authorized");
  const last = await A.queue(b, "last");
  const rejected = {
    ...bad.input,
    payload: {
      ...bad.input.payload,
      recipients: { 999999: Object.values(bad.input.payload.recipients)[0] },
    },
  };
  const reply = await a.post("/messages/batch", { messages: [first.input, rejected, last.input] });
  expect(reply.status).toBe(200);
  expect(reply.data[0].message.clientMessageId).toBe(first.id);
  expect(reply.data[1]).toMatchObject({ status: 400 });
  expect(reply.data[2].message.clientMessageId).toBe(last.id);
  await B.sync();
  expect(await B.read(a)).toEqual(["first", "last"]);
});

it("checks quota and duplicate ids before inspecting a deeply nested payload", async () => {
  const { a, b, A } = await pair();
  const record = await A.queue(b, "original");
  expect((await A.flush()).sent).toHaveLength(1);
  const payload =
    JSON.stringify(record.input.payload).slice(0, -1) +
    ',"extra":' +
    "[".repeat(20000) +
    "0" +
    "]".repeat(20000) +
    "}";
  const request = (clientMessageId: string) =>
    s.app.request("https://api.example.com/messages", {
      method: "POST",
      headers: {
        origin: APP,
        cookie: [...a.jar].map(([k, v]) => `${k}=${v}`).join("; "),
        "content-type": "application/json",
      },
      body: JSON.stringify({ ...record.input, clientMessageId, payload: null }).replace(
        '"payload":null',
        '"payload":' + payload,
      ),
    });
  const duplicate = await request(record.id);
  expect(duplicate.status).toBe(200);
  expect((await duplicate.json()).clientMessageId).toBe(record.id);
  await s.pg.query("UPDATE chat_rate_limits SET count = 120 WHERE key = $1", [`send:${a.user.id}`]);
  const limited = await request(crypto.randomUUID());
  expect(limited.status).toBe(429);
});

it("waits for every realtime batch even when another batch fails", async () => {
  const { a, b, A } = await pair();
  const records = [];
  for (let i = 0; i < 8; i++) records.push(await A.queue(b, `notify-${i}`));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let start!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const publish = vi.spyOn(s.services, "publishBatch");
  publish.mockRejectedValueOnce(new Error("fixture notification failure"));
  publish.mockImplementationOnce(async () => {
    start();
    await gate;
  });
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
  let finished = false;
  const request = a
    .post("/messages/batch", { messages: records.map(({ input }) => input) })
    .then((reply) => {
      finished = true;
      return reply;
    });
  try {
    await started;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(finished).toBe(false);
  } finally {
    release();
    try {
      await request;
    } finally {
      errorLog.mockRestore();
      publish.mockRestore();
    }
  }
  const reply = await request;
  expect(reply.status).toBe(200);
  expect(reply.data).toHaveLength(8);
});

it("still encrypts for a healthy contact device if another session is corrupt", async () => {
  const { a, b, A, B } = await pair();
  const second = await client(b);
  const first = await A.queue(b, "first");
  expect(Object.keys(first.input.payload.recipients)).toContain(String(second.deviceId));
  await A.flush();
  const db = await A.getCryptoDB();
  const tx = db.transaction("ratchet-sessions", "readwrite");
  tx.objectStore("ratchet-sessions").put({ remoteDeviceId: second.deviceId, sessions: [{}] });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const next = await A.queue(b, "second");
  expect(Object.keys(next.input.payload.recipients)).toEqual([String(B.deviceId)]);
  await A.flush();
  await B.sync();
  expect(await B.read(a)).toEqual(["first", "second"]);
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
  expect(await B.read(a, (m) => ({ ...m, clientMessageId: id }))).toEqual(["!failed"]);
  expect(await B.read(a, (m) => ({ ...m, recipientId: 999 }))).toEqual(["!failed"]);
  expect(await B.read(a)).toEqual(["real"]);
  // And afterwards, when the text is in local history.
  expect(await B.read(a, (m) => ({ ...m, content: "{}" }))).toEqual(["!not-encrypted"]);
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
  A.engine.deviceDirectory.forget();
  await A.send(b, "two");
  const { rows } = await s.pg.query<{ content: string }>(
    "SELECT content FROM chat_messages ORDER BY id",
  );
  for (const { content } of rows) {
    expect(Object.keys(JSON.parse(content).recipients)).toEqual([String(B.deviceId)]);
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
  expect((await alice.call("DELETE", `/devices/${A.deviceId}`)).status).toBe(200);
  expect((await alice.post("/messages", input)).status).toBe(403);
});

const lookups = (c: Awaited<ReturnType<typeof client>>) =>
  c.net.calls.filter((call) => call.startsWith("GET /devices/with/")).length;

it("asks for devices once for a burst of messages", async () => {
  const { b, A } = await pair();
  A.net.calls.length = 0;
  await Promise.all(Array.from({ length: 10 }, (_, i) => A.queue(b, `m${i}`)));
  expect(lookups(A)).toBe(1);
  const now = Date.now;
  Date.now = () => now() + 31_000;
  try {
    await A.queue(b, "later");
  } finally {
    Date.now = now;
  }
  expect(lookups(A)).toBe(2);
});

it("does not remember a failed device lookup", async () => {
  const { b, A } = await pair();
  A.net.down = true;
  await expect(A.queue(b, "x")).rejects.toThrow();
  A.net.down = false;
  await A.send(b, "x");
});

it("asks again for a sender it has no record of", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "one");
  await B.sync();
  // Remembers a list from before the second device existed.
  await B.queue(a, "reply");
  const second = await client(a);
  await second.send(b, "from a new device");
  B.net.calls.length = 0;
  await B.sync({ overlap: false });
  expect(lookups(B)).toBe(1);
  expect((await B.read(a)).at(-1)).toBe("!untrusted-sender");
});

it("recovers after a device it remembers was removed", async () => {
  const { b, A, B } = await pair();
  await A.send(b, "one");
  const bob = s.browser();
  await bob.post("/auth/login", { email: b.email, password: "pw-bob-12345" });
  await bob.call("DELETE", `/devices/${B.deviceId}`);
  expect((await A.send(b, "two")).rejected).toHaveLength(1);
  await expect(A.queue(b, "three")).rejects.toThrow("hasn't set up a device");
});

it("announces device changes to the person and their friends only", async () => {
  const { a, b, B } = await pair();
  const stranger = await s.member("carol");
  s.events.length = 0;
  await client(a);
  const told = () =>
    s.events
      .filter((e) => e.event === "devices")
      .map((e) => e.channel)
      .sort();
  expect(told()).toEqual([a, b].map(({ user }) => `private-user__${user.id}`).sort());
  expect(told()).not.toContain(`private-user__${stranger.user.id}`);
  s.events.length = 0;
  await b.call("DELETE", `/devices/${B.deviceId}`);
  expect(told()).toHaveLength(2);
});

it("lets the sending tab recognise its own echo", async () => {
  const { b, A } = await pair();
  const sending: string[] = [];
  s.events.length = 0;
  const record = await A.queue(b, "x");
  await A.engine.flushOutbox((id) => {
    // Before it is sent, because the echo can come before the answer.
    expect(s.events.some((e) => e.event === "message")).toBe(false);
    sending.push(id);
  });
  expect(sending).toEqual([record.id]);
  for (const event of s.events.filter((e) => e.event === "message")) {
    expect(event.data).toMatchObject({ clientMessageId: record.id });
  }
});

it("fetches only what is new without the overlap", async () => {
  const { b, A, B } = await pair();
  for (const body of ["one", "two", "three"]) await A.send(b, body);
  const { cursor } = await B.syncFully();
  await A.send(b, "four");
  const seen: number[] = [];
  await B.syncFully({ after: cursor, overlap: false, onMessage: ({ id }) => seen.push(id) });
  expect(seen).toHaveLength(1);
  seen.length = 0;
  await B.syncFully({ after: cursor, overlap: true, onMessage: ({ id }) => seen.push(id) });
  expect(seen).toHaveLength(4);
});

it("gives each tab everything, however far another tab has got", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "before");
  const { cursor } = await B.syncFully();
  await A.send(b, "while apart");
  // The first tab takes it and moves the place they share.
  await B.syncFully({ after: cursor, overlap: false });
  // The second tab still gets it.
  const second = await B.syncFully({ after: cursor, overlap: false });
  expect(second.fresh).toHaveLength(1);
  expect(await B.read(a)).toEqual(["before", "while apart"]);
  // And a tab that is behind never moves the shared place back.
  expect(await B.cryptoStore.getSyncCursor()).toBe(second.cursor);
  await B.syncFully({ after: 0, overlap: false });
  expect(await B.cryptoStore.getSyncCursor()).toBe(second.cursor);
});

it("finds a message whose id came late by looking back", async () => {
  const { a, b, A, B } = await pair();
  await A.send(b, "late");
  await A.send(b, "early");
  // As if the first were not committed yet when the second was read.
  const { rows } = await s.pg.query<any>("SELECT * FROM chat_messages ORDER BY id LIMIT 1");
  await s.pg.query("DELETE FROM chat_messages WHERE id = $1", [rows[0].id]);
  const { cursor } = await B.syncFully({ overlap: false });
  const [row] = rows;
  await s.pg.query(
    "INSERT INTO chat_messages (id, sender_id, recipient_id, content, protocol_version, client_message_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [
      row.id,
      row.sender_id,
      row.recipient_id,
      row.content,
      row.protocol_version,
      row.client_message_id,
      row.created_at,
    ],
  );
  const seen: number[] = [];
  const onMessage = ({ id }: { id: number }) => seen.push(id);
  await B.syncFully({ after: cursor, overlap: false, onMessage });
  expect(seen).toHaveLength(0);
  await B.syncFully({ after: cursor, overlap: true, onMessage });
  expect(seen).toContain(row.id);
  expect(await B.read(a)).toEqual(["late", "early"]);
});

it("sends messages queued in the same instant in order", async () => {
  const { a, b, A, B } = await pair();
  const now = Date.now();
  const clock = Date.now;
  Date.now = () => now;
  const expected = Array.from({ length: 30 }, (_, i) => `m${i}`);
  try {
    for (const body of expected) await A.queue(b, body);
  } finally {
    Date.now = clock;
  }
  await A.flush();
  await B.sync();
  expect(await B.read(a)).toEqual(expected);
});

it("does not download what this device sent when it starts again", async () => {
  const { a, b, A, B } = await pair();
  await B.send(a, "hello");
  await A.sync();
  for (let i = 0; i < 130; i++) {
    if (i % 100 === 0) await s.pg.query("DELETE FROM chat_rate_limits");
    await A.send(b, `m${i}`);
  }
  await B.sync();
  await B.send(a, "reply");
  const seen: number[] = [];
  const { cursor, fresh } = await A.syncFully({ onMessage: ({ id }) => seen.push(id) });
  // The overlap reaches back no further than messages of its own.
  expect(fresh).toHaveLength(1);
  expect(seen.length).toBeLessThanOrEqual(2);
  expect(await A.cryptoStore.getSyncCursor()).toBe(cursor);
  expect((await A.read(b)).at(-1)).toBe("reply");
  // Another device of the same person still gets all of it.
  const { data } = await a.get(`/messages/sync?after=0&except=${A.deviceId + 1000}`);
  expect(data.messages).toHaveLength(100);
}, 60_000);

it("refuses a one-time key used twice, even within one batch", async () => {
  const [a, b, c] = [await s.member("alice"), await s.member("bob"), await s.member("carol")];
  await s.befriend(a, b);
  await s.befriend(c, b);
  const [A, B, C] = [await client(a), await client(b), await client(c)];
  const { rows } = await s.pg.query<any>(
    "SELECT * FROM chat_device_one_time_prekeys WHERE device_id = $1 ORDER BY id LIMIT 1",
    [B.deviceId],
  );
  await A.send(b, "from alice");
  // A server that hands the same one-time key out again.
  const [key] = rows;
  await s.pg.query(
    "INSERT INTO chat_device_one_time_prekeys (id, device_id, key_id, public_key) VALUES ($1,$2,$3,$4)",
    [key.id, key.device_id, key.key_id, key.public_key],
  );
  await C.send(b, "from carol");
  // Both handshakes arrive in the same page.
  await B.sync();
  expect(await B.read(a)).toEqual(["from alice"]);
  expect(await B.read(c)).toEqual(["!failed"]);
});

it("starts a new device's history where it was registered", async () => {
  const { b, A, B } = await pair();
  await A.send(b, "before");
  const syncFrom = async (deviceId: number) =>
    (
      await s.pg.query<{ sync_from: number }>("SELECT sync_from FROM chat_devices WHERE id = $1", [
        deviceId,
      ])
    ).rows[0].sync_from;
  const [{ last }] = (
    await s.pg.query<{ last: number }>("SELECT max(id) AS last FROM chat_messages")
  ).rows;
  expect(await syncFrom(B.deviceId)).toBe(0);

  // The same keys registering again, as a retried setup would, keep their start.
  const { encodeBase64 } = await import("@chat/core/encoding");
  const P = await import("@chat/core/primitives");
  const identity = (await B.sessionStore.getIdentityKeys())!;
  const pair2 = P.generateX25519KeyPair();
  const kem = P.generateKemKeyPair();
  const again = await b.post("/devices", {
    devicePublicKey: encodeBase64(identity.dhKeyPair.publicKey),
    identitySigningPublicKey: encodeBase64(identity.signingKeyPair.publicKey),
    deviceName: "again",
    signedPreKey: {
      keyId: B.engine.generateKeyId(),
      publicKey: encodeBase64(pair2.publicKey),
      kemPublicKey: encodeBase64(kem.publicKey),
      signature: encodeBase64(
        B.engine.signSignedPreKey(
          identity.signingKeyPair.privateKey,
          identity.dhKeyPair.publicKey,
          pair2.publicKey,
          kem.publicKey,
        ),
      ),
    },
    oneTimePreKeys: [{ keyId: 1, publicKey: encodeBase64(P.generateX25519KeyPair().publicKey) }],
  });
  expect(again.data).toEqual({ deviceId: B.deviceId, syncFrom: 0 });

  // A new device starts after everything already sent: none of it can be
  // for it. What comes next is still fetched.
  const second = await client(b);
  expect(await syncFrom(second.deviceId)).toBe(last);
  await second.cryptoStore.saveSyncCursor(last);
  await A.send(b, "after");
  const seen: number[] = [];
  await second.syncFully({ overlap: false, onMessage: ({ id }) => seen.push(id) });
  expect(seen).toHaveLength(1);
  expect(seen[0]).toBeGreaterThan(last);
});
