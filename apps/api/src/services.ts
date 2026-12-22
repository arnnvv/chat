import { createHash } from "node:crypto";

import { Pool } from "@neondatabase/serverless";
import { createTransport } from "nodemailer";
import Pusher from "pusher";
import { UTApi } from "uploadthing/server";

import { env, loadConfig } from "@/config";
import type { Services } from "@/context";
import { createDb } from "@/db";

export function createServices(): Services {
  const pool = new Pool({ connectionString: env("DATABASE_URL") });
  // An idle connection dropping must not take the process down with it.
  pool.on("error", (error: Error) => console.error("Database pool:", error));

  const mail = createTransport({
    host: env("SMTP_HOST"),
    port: Number(env("SMTP_PORT")),
    secure: true,
    auth: { user: env("EMAIL"), pass: env("EMAIL_PASS") },
  });
  const pusher = new Pusher({
    appId: env("PUSHER_APP_ID"),
    key: process.env.PUSHER_APP_KEY || env("NEXT_PUBLIC_PUSHER_APP_KEY"),
    secret: env("PUSHER_APP_SECRET"),
    cluster: process.env.PUSHER_APP_CLUSTER || env("NEXT_PUBLIC_PUSHER_APP_CLUSTER"),
    useTLS: true,
  });
  const uploads = new UTApi({ token: env("UPLOADTHING_TOKEN") });

  return {
    db: createDb(pool),
    config: loadConfig(),
    async sendMail(to, subject, text) {
      await mail.sendMail({ from: env("EMAIL"), to, subject, text });
    },
    async publish(channels, event, data) {
      await pusher.trigger(channels, event, data);
    },
    async publishBatch(events) {
      await pusher.triggerBatch(events);
    },
    authorizeChannel: (socketId, channel) => pusher.authorizeChannel(socketId, channel),
    async uploadImage(file) {
      const result = await uploads.uploadFiles(file);
      if (result.error) {
        throw new Error(result.error.message);
      }
      return result.data.ufsUrl;
    },
    async isPasswordBreached(password) {
      // Only the first five characters of the hash leave this server.
      const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
      const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
        signal: AbortSignal.timeout(5000),
      });
      return response.ok && (await response.text()).includes(`${hash.slice(5)}:`);
    },
  };
}
