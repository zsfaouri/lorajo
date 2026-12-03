-- LORA Invitations: the PC sender (WhatsApp from the owner's own PC, pull based).
-- Only the new statements; invitations.sql carries the same statements as Part 6.
-- Safe to run more than once (Supabase SQL editor, the migration runner or psql).
-- Run this BEFORE deploying the PC sender code.
--
-- ORDER MATTERS. Step 1 adds two values to an enum. Postgres does not allow a
-- new enum value to be USED in the transaction that added it, so:
--   * the two ALTER TYPE statements come first and stay outside BEGIN / COMMIT;
--   * nothing in this file uses 'QUEUED' or 'SENDING' (no UPDATE, no DEFAULT,
--     no partial index on them). The application starts using them after the
--     deploy, in its own later transactions.
-- This keeps the file safe when a runner wraps the whole script in one
-- transaction and when it runs statement by statement.

-- Step 1: message states of the queue.
--   QUEUED  = waiting for a PC sender to pick it up
--   SENDING = claimed by a PC sender (see "leaseUntil")
ALTER TYPE "InviteMessageStatus" ADD VALUE IF NOT EXISTS 'QUEUED';
ALTER TYPE "InviteMessageStatus" ADD VALUE IF NOT EXISTS 'SENDING';

-- Step 2: columns, index and the provider list.
BEGIN;

-- InviteMessage: when it entered the queue, and until when the PC that claimed
-- it may keep it. A claim whose lease has passed is handed out again.
ALTER TABLE "InviteMessage" ADD COLUMN IF NOT EXISTS "queuedAt" TIMESTAMP(3);
ALTER TABLE "InviteMessage" ADD COLUMN IF NOT EXISTS "leaseUntil" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "InviteMessage_status_queuedAt_idx" ON "InviteMessage"("status", "queuedAt");

-- InviteSettings: the PC sender. "agentKeyHash" is the SHA-256 (hex) of the PC
-- key; the key itself is shown once in the admin and is never stored. The other
-- columns are the last heartbeat of the PC sender (no secret in them).
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "agentKeyHash" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "agentSeenAt" TIMESTAMP(3);
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "agentState" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "agentPhone" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "agentName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "agentVersion" TEXT NOT NULL DEFAULT '';

-- New provider value 'pc' (WhatsApp from this PC). Drop and re-add the check so
-- the statement gives the same result on every run.
ALTER TABLE "InviteSettings" DROP CONSTRAINT IF EXISTS "InviteSettings_provider_check";
ALTER TABLE "InviteSettings" ADD CONSTRAINT "InviteSettings_provider_check"
  CHECK ("provider" IN ('manual', 'meta', 'personal', 'openwa', 'pc'));

COMMIT;
