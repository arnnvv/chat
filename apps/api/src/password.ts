import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULTS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

function derive(password: string, nonce: Buffer, options: typeof DEFAULTS) {
  return new Promise<Buffer>((resolve, reject) =>
    argon2(
      "argon2id",
      { message: password, nonce, ...options },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}

const encode = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");

/** The standard PHC format, as written by the previous argon2 package. */
export async function hashPassword(password: string) {
  const nonce = randomBytes(16);
  const key = await derive(password, nonce, DEFAULTS);
  const { memory, passes, parallelism } = DEFAULTS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(nonce)}$${encode(key)}`;
}

export async function verifyPassword(hash: string, password: string) {
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/.exec(
      hash,
    );
  if (!match) {
    return false;
  }
  const [, memory, passes, parallelism, nonce, expected] = match;
  const key = Buffer.from(expected, "base64");
  const actual = await derive(password, Buffer.from(nonce, "base64"), {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: key.length,
  });
  return timingSafeEqual(key, actual);
}

let decoy: Promise<string> | undefined;

/** Takes as long as a real check, so timing doesn't reveal who has an account. */
export async function verifyNothing(password: string) {
  decoy ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(await decoy, password);
}
