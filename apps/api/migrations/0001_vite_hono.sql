-- Additive and safe to run more than once. Outstanding email codes stop
-- working, because codes are now stored hashed.
ALTER TABLE "chat_email_verification_request" ADD COLUMN IF NOT EXISTS "purpose" text DEFAULT 'verify' NOT NULL;
ALTER TABLE "chat_email_verification_request" ADD COLUMN IF NOT EXISTS "attempts" integer DEFAULT 0 NOT NULL;
ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "client_message_id" text;
CREATE INDEX IF NOT EXISTS "messages_recipient_id_idx" ON "chat_messages" ("recipient_id", "id");
CREATE INDEX IF NOT EXISTS "messages_sender_id_idx" ON "chat_messages" ("sender_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "messages_sender_client_id_idx" ON "chat_messages" ("sender_id", "client_message_id");
CREATE TABLE IF NOT EXISTS "chat_password_reset_tokens" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "chat_users"("id") ON DELETE CASCADE,
  "expires_at" timestamp with time zone NOT NULL
);
CREATE TABLE IF NOT EXISTS "chat_rate_limits" (
  "key" text PRIMARY KEY NOT NULL,
  "count" integer NOT NULL,
  "reset_at" timestamp with time zone NOT NULL
);
