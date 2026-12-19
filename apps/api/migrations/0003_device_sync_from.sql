-- Additive and safe to run more than once.
-- Where a device's history starts; null for devices from before this.
ALTER TABLE "chat_devices" ADD COLUMN IF NOT EXISTS "sync_from" integer;
