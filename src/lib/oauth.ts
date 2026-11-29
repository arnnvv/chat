import { appConfig } from "./config";
import { encodeBase64urlNoPadding } from "./encoding";
import { GitHub } from "./github";
import { Google } from "./google";

export function generateState() {
  const randomValues = new Uint8Array(32);
  crypto.getRandomValues(randomValues);
  return encodeBase64urlNoPadding(randomValues);
}

export function generateCodeVerifier() {
  const randomValues = new Uint8Array(32);
  crypto.getRandomValues(randomValues);
  return encodeBase64urlNoPadding(randomValues);
}

export function generateNonce() {
  const randomValues = new Uint8Array(32);
  crypto.getRandomValues(randomValues);
  return encodeBase64urlNoPadding(randomValues);
}

export const google = new Google(
  appConfig.google.clientId,
  appConfig.google.clientSecret,
  appConfig.google.redirectUrl,
);

export const github = new GitHub(
  appConfig.github.clientId,
  appConfig.github.clientSecret,
  appConfig.github.redirectUrl,
);
