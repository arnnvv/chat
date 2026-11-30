export interface Config {
  appOrigin: string;
  apiOrigin: string;
  secure: boolean;
  google: { clientId: string; clientSecret: string };
  github: { clientId: string; clientSecret: string };
}

export function env(key: string) {
  const value = process.env[key];
  if (!value) {
    throw new Error(`${key} environment variable is not set.`);
  }
  return value;
}

function origin(key: string) {
  const url = new URL(env(key));
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error(`${key} must use https.`);
  }
  return url.origin;
}

export function loadConfig(): Config {
  const deploymentHost =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  const appOrigin = deploymentHost
    ? new URL(`https://${deploymentHost}`).origin
    : origin("APP_ORIGIN");
  const apiOrigin = deploymentHost ? appOrigin : origin("API_ORIGIN");
  if (!deploymentHost && appOrigin === apiOrigin) {
    // Anything the API served would then run with access to the app's keys.
    throw new Error("APP_ORIGIN and API_ORIGIN must be different origins.");
  }
  return {
    appOrigin,
    apiOrigin,
    secure: apiOrigin.startsWith("https:"),
    google: {
      clientId: env("GOOGLE_CLIENT_ID"),
      clientSecret: env("GOOGLE_CLIENT_SECRET"),
    },
    github: {
      clientId: env("GITHUB_CLIENT_ID"),
      clientSecret: env("GITHUB_CLIENT_SECRET"),
    },
  };
}
