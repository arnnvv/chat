import type { Config } from "@/config";
import type { Db } from "@/db";

/** Everything outside this process, so tests can replace it. */
export interface Services {
  db: Db;
  config: Config;
  sendMail(to: string, subject: string, text: string): Promise<void>;
  /** One event to up to 100 channels. */
  publish(channels: string[], event: string, data: unknown): Promise<void>;
  /** Up to ten individual channel events in one request. */
  publishBatch(events: Array<{ channel: string; name: string; data: unknown }>): Promise<void>;
  authorizeChannel(socketId: string, channel: string): unknown;
  uploadImage(file: File): Promise<string>;
  isPasswordBreached(password: string): Promise<boolean>;
}
