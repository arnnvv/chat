-- Run as a standalone statement so live message writes can continue during the build.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "messages_sender_recipient_id_idx"
  ON "chat_messages" ("sender_id", "recipient_id", "id" DESC);
