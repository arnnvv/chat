import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import type { Config } from "@/config";
import type * as schema from "@/db/schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Everything outside this process, so tests can replace it. */
export interface Services {
  db: Db;
  config: Config;
  sendMail(to: string, subject: string, text: string): Promise<void>;
  publish(channel: string, event: string, data: unknown): Promise<void>;
  authorizeChannel(socketId: string, channel: string): unknown;
  uploadImage(file: File): Promise<string>;
  isPasswordBreached(password: string): Promise<boolean>;
}
