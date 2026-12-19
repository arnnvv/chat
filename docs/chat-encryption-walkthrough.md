# From The Engineering of Trust to the Double Ratchet

Alice opens Chat and sends Bob three messages. Bob gets the first one, then the third. The second is still on its way.

Bob already has a secret he shares with Alice. That was the problem your article solved. Now he has a different problem. He needs to open the third message, remember enough to open the second one later, and keep both cases working if someone sends him a corrupted message in between.

That’s the distance between **agreeing on a secret** and **running an encrypted conversation**. The Double Ratchet is what Chat uses to cross it. [The Engineering of Trust](https://www.arnnvv.com/my-writings/the-engineering-of-trust/) · [Signal’s Double Ratchet overview](https://signal.org/docs/specifications/doubleratchet/#overview)

## Start here if the first two messages are still fuzzy

Alice wants to send “hello” and then “you there?” Bob won’t reply yet. Let’s follow the numbers and stop before the reply.

### What a KDF actually does

KDF stands for **key derivation function**. Give it some starting material and any other inputs it needs, and it gives you bytes you can use as keys. Run the same function with the exact same inputs on two devices and they get the exact same output. That’s the part that makes the whole thing work. Alice and Bob can do the calculation locally and agree on the answer without sending the answer to each other.

Chat uses two versions of this idea. At the start of a chain it uses **HKDF** to get an updated root key and a chain key. For each message it uses **HMAC-SHA-256** twice. Think of the two calls as “give me the key for this message” and “give me the chain key for next time.” In the code, those two labels are just the bytes `0x01` and `0x02`. [Root derivation](../packages/core/src/double-ratchet.ts#L157) · [One chain step](../packages/core/src/kdf-chain.ts#L6)

### Where the first chain key comes from

Start with the shared secret from the handshake. Call it `R0`. The session uses it as the starting **root key**.

1. Alice creates a new Diffie–Hellman key pair for the ratchet. She uses its private half with Bob’s published signed DH prekey to calculate a DH result.
2. Alice puts `R0` and that DH result into HKDF. Chat asks for 64 bytes. The first 32 become the updated root key `R1`. The next 32 become `C0`, the first chain key for Alice → Bob.
3. Alice puts her new ratchet **public** key in the message header. When Bob reads it, he combines it with the private half of his signed DH prekey. This is the same private/public calculation from your article, so Bob gets the same DH result. He uses that result and his copy of `R0` in HKDF and gets the same `R1` and `C0`. Alice labels `C0` her **sending** chain key. Bob labels it his **receiving** chain key. Those two fields hold the same bytes for that direction.

The three key slots you saw are **root**, **sending chain**, and **receiving chain**. They aren’t three keys Alice has to come up with before she can send. At this point Alice has a root and a sending chain. The chain for Bob → Alice is set up with another DH step. In fact, Bob’s code prepares his sending chain while handling Alice’s first message. You can set that part aside while tracing the two messages below. [Alice’s initial state](../packages/core/src/double-ratchet.ts#L238) · [Bob’s receive and send chain setup](../packages/core/src/double-ratchet.ts#L214)

### Send “hello,” then “you there?”

| Message | Alice’s browser | Bob’s browser |
| --- | --- | --- |
| “hello” | Starts with `C0`. Runs the two HMAC calls to get message key `M0` and next chain key `C1`. Encrypts with `M0` and keeps `C1`. | Starts with the same `C0`. Runs the same two calls, gets the same `M0` and `C1`, opens “hello” with `M0`, and keeps `C1`. |
| “you there?” | Starts with `C1`. Gets message key `M1` and next chain key `C2`. Encrypts with `M1` and keeps `C2`. | Starts with the same `C1`. Gets the same `M1` and `C2`, opens “you there?” with `M1`, and keeps `C2`. |

The detail to hold onto is that `C1` and `M0` come out of the **same step**. The next message key `M1` comes from `C1`. The text “hello” and the key that encrypted it don’t feed into that next calculation. The **ratchet** is the process of moving the chain forward. **State** is the record of where the device is right now, including which chain key it has and which message number comes next. [Sending code](../packages/core/src/double-ratchet.ts#L290) · [Receiving code](../packages/core/src/double-ratchet.ts#L332)

If you can trace those two rows, you’ve followed one half of the Double Ratchet. The other half uses the same Diffie–Hellman idea again to give the conversation a new chain. That’s the part to read next in **Walk through the first reply**.

## 1. The handshake gets Alice and Bob to the same starting point

In your Diffie–Hellman example, Alice combines her private value with Bob’s public value. Bob does the opposite. Both sides get the same secret, and that secret never crosses the network. Chat uses X25519 for that sort of calculation.

For chat, Bob might be offline when Alice sends the first message. His device has already published some public **prekeys**. Alice’s browser gets Bob’s bundle from the server, checks its identity keys against the ones it has pinned for that device, and checks the signed prekey. It combines several X25519 results and an ML-KEM-768 shared secret through HKDF. Alice sends enough public handshake data for Bob to reconstruct the same starting secret when he comes back. If the server had a one-time prekey available, it hands out that public key once. Bob’s device consumes the private half when it successfully saves the result of the first decryption that uses it. [Bundle endpoint](../apps/api/src/keys.ts#L253) · [Handshake implementation](../packages/core/src/x3dh.ts#L82) · [Receiving the handshake](../packages/core/src/engine.ts#L257)

There are two separate jobs here. The pinned identity and signature help answer **whose keys are these?** The handshake answers **how do those devices arrive at the same secret?** A successful calculation alone wouldn’t tell Alice who supplied the public key. When you read the repo, trace the trust check in the engine and the key agreement in `x3dh.ts` as separate steps. Chat’s code is the source of truth for its wire format. The Signal spec is the reference for the ratchet ideas. [Device trust and handshake setup](../packages/core/src/engine.ts#L190)

## 2. The first ratchet gives each message a different key

Say Alice has a secret called `C0`. It’s the starting **chain key** for sending in one direction. One step produces two outputs.

```text
C0 → message key M0 + next chain key C1
C1 → message key M1 + next chain key C2
C2 → message key M2 + next chain key C3
```

Alice encrypts the first message with `M0` and keeps `C1` so she can send another message. The next message gets `M1`. The message key has one job, which is to encrypt or decrypt its message. The chain key has a different job, which is to produce the next pair of outputs.

In Chat, `advanceChainKey` is two HMAC-SHA-256 calls. Both use the current chain key, with a different fixed input for each output. One gives you the message key and the other gives you the next chain key. Bob starts with the same `C0` on his receiving side, so he can derive the same `M0` Alice used. Neither device sends `M0` over the network. [The entire chain-step function](../packages/core/src/kdf-chain.ts#L6)

This is the **symmetric-key ratchet**. Advancing from `C1` to `C2` is easy for someone who holds `C1`. Going backward from `C2` to recover `C1` should be computationally infeasible. So a later chain key doesn’t give you the earlier message keys that were already discarded. There’s a catch. If someone steals `C2`, they can still work **forward** to `M2`, `C3`, and beyond. The second ratchet is there because of that catch. [Signal’s symmetric-key ratchet](https://signal.org/docs/specifications/doubleratchet/#symmetric-key-ratchet)

## 3. There are two directions, so each device keeps two message chains

If Alice sends five messages and Bob sends one, their counters shouldn’t have to move in lockstep. Alice’s five sends advance one chain. Bob’s one send advances a different chain.

| Direction | Alice’s device | Bob’s device |
| --- | --- | --- |
| Alice → Bob | Sending chain | Receiving chain |
| Bob → Alice | Receiving chain | Sending chain |

This is why a session has both a `sendingChainKey` and a `receivingChainKey`, plus a counter for each. Bob’s receiving chain follows Alice’s sending chain as her messages arrive. It can temporarily be behind if he’s offline. Chat keeps this state per remote device. Bob’s phone and Bob’s laptop can have separate sessions with Alice’s phone. [The session fields](../packages/core/src/double-ratchet.ts#L42) · [How Chat encrypts for multiple devices](../packages/core/src/engine.ts#L674)

There is also a third secret in the session, the **root key**. The root key is used when Chat mixes in a new Diffie–Hellman result and starts a new message chain. Your normal message reads and sends advance their respective chain keys. They don’t run a new DH exchange just because another message exists.

## 4. The second ratchet brings in a new secret

Go back to the part of your article where Alice uses her private value and Bob’s public value, and Bob gets the same result from his private value and Alice’s public value. Chat does that again during the conversation, using **ratchet key pairs** that change over time.

When Chat sees a new ratchet public key from the other device, it uses two DH calculations on the receiving device.

1. Use the private key you already have with the new public key you just received. That gives you the same DH result the sender used, so you can build the matching **receiving** chain.
2. Generate a fresh local key pair and use its private key with that same remote public key. That gives you a new **sending** chain. Your next outgoing header carries your new public key, so the other device can build its matching receiving chain.

Each calculation feeds the current root key and the DH result into HKDF. The outputs are an updated root key and a chain key. The root moves forward on both sides in the same order. They don’t have to be at the same step at the same instant. [Chat’s root derivation and DH step](../packages/core/src/double-ratchet.ts#L157) · [Signal’s DH ratchet diagrams](https://signal.org/docs/specifications/doubleratchet/#diffie-hellman-ratchet)

### Walk through the first reply

Call the handshake secret `R0`. Call Bob’s starting ratchet public key `B0`. In Chat, `B0` starts as Bob’s signed DH prekey. Alice creates a new ratchet pair `A0`. Those labels refer to the ratchet keys. The ephemeral key in the initial handshake is a different key.

| Moment | What Alice does | What Bob does |
| --- | --- | --- |
| Alice sends “hello” | Her private `A0` and Bob’s public `B0` give her a DH result. She mixes it with `R0` and gets `R1` and the Alice → Bob chain. Her header carries public `A0`. | His session starts at `R0`, waiting for an incoming ratchet header. |
| Bob opens “hello” | Alice can keep sending on her current chain while waiting for a reply. | Bob sees `A0`. His private `B0` and Alice’s public `A0` give the same result. He gets `R1` and the matching receiving chain. He then generates `B1`, uses it with public `A0`, and advances to `R2` with a new Bob → Alice sending chain. |
| Bob sends “hi back” | Alice sees public `B1` in the reply. Her private `A0` and Bob’s public `B1` let her reach `R2` and open the reply. She then generates `A1` and prepares a new sending chain. | Bob sends on the chain he already prepared and includes public `B1` in the header. |

The idea is that each reply can carry a new public key that lets the other device do the next DH step. If someone gets a snapshot of the current chain keys, they may be able to read messages along those chains. A later DH step can move the conversation beyond what they know once they lose access and the devices mix in a fresh secret they can’t compute. There’s no automatic recovery from someone who still controls a device. [Initiator and responder setup](../packages/core/src/double-ratchet.ts#L238) · [Signal’s recovery discussion](https://signal.org/docs/specifications/doubleratchet/#recovery-from-compromise)

So the two ratchets solve different parts of the problem. **The symmetric ratchet makes a new key for every message. The DH ratchet periodically gives the message chains a new starting point.**

## 5. What’s in the message header?

Bob needs to know which chain and which step to use before he can open the message. Chat sends three pieces of ratchet information alongside the ciphertext.

| Field | What it tells Bob |
| --- | --- |
| `dhPublicKey` | The sender’s current ratchet public key. A new one can signal a change of chain. |
| `messageNumber` | The position on that chain, starting at zero. |
| `prevChainLength` | How many messages went out on the sender’s previous chain. On a switch, Bob can use it to work out how many keys to save from that old chain. |

These are **ratchet counters**, separate from the database message ID that Chat uses for history and sync. The first message on two different chains can have the same ratchet number. That’s why a saved skipped key is looked up by **public key and message number together**.

Chat uses AES-GCM for each message. The header is visible so Bob can decide what to do, and its serialized bytes are included in the associated data. This ties the header to the authentication check. The current encrypted inner envelope also includes the sender, recipient, and client message ID. After decryption, Chat checks those against the message it was asked to open. [Header serialization and lookup](../packages/core/src/double-ratchet.ts#L144) · [Associated data](../packages/core/src/double-ratchet.ts#L121) · [Inner envelope](../packages/core/src/envelope.ts#L39)

## 6. Now open message 3 before message 2

Let’s go back to the beginning. For this example, all three messages are on the same sending chain. We’ll call them message 1, 2, and 3, although their header numbers are 0, 1, and 2.

1. **Message 1 arrives.** Bob derives its message key, opens it, and advances his receiving chain. He’s ready to derive the key for message 2.
2. **Message 3 arrives next.** Its header tells Bob how far ahead it is. He derives message 2’s key on the way and saves it. Then he derives message 3’s key and opens message 3. His chain is now ready for the fourth message.
3. **Message 2 finally arrives.** Bob finds the exact saved key for message 2. He opens it and removes that saved key. His main receiving chain stays where it is. It doesn’t rewind.

The same idea works across a chain change. Suppose Alice sent three messages on her old chain and Bob only opened the first. A message on Alice’s new chain says the old chain had length three. Bob can derive and save the two missing old keys before switching to the new receiving chain. If either old message arrives later, Bob can look up its key directly. Chat puts bounds on how far it will skip, how many skipped keys it retains, and how long it keeps them. A device can’t necessarily decrypt arbitrarily late messages from keys it has already dropped. [Skipping keys](../packages/core/src/double-ratchet.ts#L171) · [Receive order in Chat](../packages/core/src/double-ratchet.ts#L332)

## 7. What if message 3 is corrupted?

Bob figures out which keys might open it before AES-GCM can tell him whether it’s valid. That means he may need to advance a chain, set aside skipped keys, or start a new chain **during an attempt that could fail**.

If Chat saved all those changes immediately, a bad message could leave Bob’s real state in the wrong place. Instead, `ratchetDecrypt` works on a temporary copy. If authentication fails, it throws away the attempt. If it succeeds, the engine checks the decrypted envelope and commits the updated session, cached text, and any consumed one-time prekey together in IndexedDB. The browser can then restart without finding that the ratchet advanced but the text was lost. [Decryption attempt](../packages/core/src/double-ratchet.ts#L332) · [Engine commit](../packages/core/src/engine.ts#L402) · [IndexedDB transaction](../packages/core/src/session-store.ts#L434)

One useful distinction here is between **protecting old ciphertext through key evolution** and **protecting the device itself**. If someone can read Chat’s locally cached plaintext on an unlocked device, they don’t need to derive an old message key to read that cache. The ratchet explains what someone can work out from particular keys. It doesn’t make data the device already has unreadable to someone with access to that device.

## 8. Where the copy proposal fits

This is a small part of the story. The decrypt function makes a deep copy so Bob’s saved session survives a failed attempt. Some helpers then copy that work in progress again, including the map of skipped keys.

The proposal is to keep **one isolated working copy per decryption attempt**. Work out message 2’s saved key on that copy. Work out message 3’s key on the same copy. Give AES-GCM message 3’s key, and save the resulting state only if all checks pass.

There are still two different message keys. There is still a fresh DH calculation at the same points. The optimization changes which temporary object holds the results. The initial copy must still isolate mutable key buffers from the saved session, including buffers the attempt may wipe. A failed attempt must leave the original chain, counters, and skipped keys usable for the real message. [Deep copy](../packages/core/src/double-ratchet.ts#L80) · [Helpers that currently copy](../packages/core/src/double-ratchet.ts#L180)

## Read the repo in this order

1. **See one chain step.** Read `advanceChainKey` and point to the output used to encrypt now and the output saved for later. That’s the smallest useful starting point. [Chain step](../packages/core/src/kdf-chain.ts#L6)
2. **Watch Bob receive out of order.** The existing ratchet test sends six messages, tries a corrupted copy before every real one, and retries the real message as a replay. Step through it and watch `recvMessageNumber` and the number of entries in `skippedKeys`. The key bytes can stay out of your debugger output. [Reordering, tampering, and replay test](../packages/core/test/core.test.ts#L33)
3. **Watch Bob reply.** The two-client test sends “hello,” then “hi back,” then “third.” Put a breakpoint in `performDHRatchet` and follow which header public key changed. Look for the receiving chain being set before the new sending chain. [DH step](../packages/core/src/double-ratchet.ts#L214) · [Two-client chat test](../apps/api/test/chat.test.ts#L143)
4. **Follow one message all the way to disk.** Start at `queueMessage` on Alice’s device and `commitDecryption` on Bob’s. The server stores the encrypted payload in between. This is where the crypto algorithm meets the parts of the app that deal with retries and crashes. [Queueing](../packages/core/src/engine.ts#L674) · [Server storage](../apps/api/src/messages.ts#L74) · [Decryption commit](../packages/core/src/session-store.ts#L434)

A good check that it clicked is to explain what Bob keeps after message 3, what he throws away if message 3 is corrupted, and why his reply can start a new chain. Once you can answer those three, the extra-copy question becomes a small implementation detail.
