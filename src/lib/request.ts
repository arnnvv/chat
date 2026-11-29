import { headers } from "next/headers";
import { connection } from "next/server";
import { RefillingTokenBucket } from "./rate-limit";

export const globalBucket = new RefillingTokenBucket<string>(100, 1);

export async function globalGETRateLimit() {
  const clientIP = (await headers()).get("X-Forwarded-For");
  if (clientIP === null) return true;
  // The token bucket reads the clock, so this must run per request.
  await connection();

  return globalBucket.consume(clientIP, 1);
}

export async function globalPOSTRateLimit() {
  const clientIP = (await headers()).get("X-Forwarded-For");
  if (clientIP === null) return true;
  // The token bucket reads the clock, so this must run per request.
  await connection();

  return globalBucket.consume(clientIP, 3);
}
