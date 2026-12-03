-- LORA Invitations and RSVP: raw SQL migration (Supabase SQL editor or psql).
-- Safe to run more than once. Matches the Prisma models InviteEvent, Invitee,
-- InviteTemplate, InviteMessage, InviteSettings in prisma/schema.prisma.
-- Run this BEFORE deploying the code.
-- The "Locale" enum (EN, AR) already exists and is reused for invitee language.

BEGIN;

-- Enums (CREATE TYPE has no IF NOT EXISTS, so guard each one)
DO $$ BEGIN
  CREATE TYPE "InviteStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "RsvpStatus" AS ENUM ('PENDING', 'YES', 'NO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "InviteChannel" AS ENUM ('WHATSAPP', 'EMAIL', 'MANUAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- InviteEvent
CREATE TABLE IF NOT EXISTS "InviteEvent" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleAr" TEXT NOT NULL DEFAULT '',
    "startsAt" TIMESTAMP(3),
    "location" TEXT NOT NULL DEFAULT '',
    "locationAr" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "descriptionAr" TEXT NOT NULL DEFAULT '',
    "status" "InviteStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InviteEvent_pkey" PRIMARY KEY ("id")
);

-- Invitee
CREATE TABLE IF NOT EXISTS "Invitee" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "language" "Locale" NOT NULL DEFAULT 'EN',
    "token" TEXT NOT NULL,
    "rsvp" "RsvpStatus" NOT NULL DEFAULT 'PENDING',
    "partySize" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT NOT NULL DEFAULT '',
    "respondedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "sentVia" "InviteChannel",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invitee_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Invitee_partySize_check" CHECK ("partySize" BETWEEN 0 AND 50)
);

-- InviteTemplate
CREATE TABLE IF NOT EXISTS "InviteTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" "Locale" NOT NULL DEFAULT 'EN',
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InviteTemplate_pkey" PRIMARY KEY ("id")
);

-- Indexes (names follow Prisma conventions)
CREATE UNIQUE INDEX IF NOT EXISTS "Invitee_token_key" ON "Invitee"("token");
-- Blocks duplicate phones per event. NULL phones are never equal in Postgres,
-- so people without a phone number are not affected.
CREATE UNIQUE INDEX IF NOT EXISTS "Invitee_eventId_phone_key" ON "Invitee"("eventId", "phone");
CREATE INDEX IF NOT EXISTS "Invitee_eventId_idx" ON "Invitee"("eventId");
CREATE INDEX IF NOT EXISTS "Invitee_eventId_rsvp_idx" ON "Invitee"("eventId", "rsvp");

-- Foreign key, deleting an event deletes its invitees
DO $$ BEGIN
  ALTER TABLE "Invitee"
    ADD CONSTRAINT "Invitee_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "InviteEvent"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Row level security: the app connects with a server-side database role, so
-- the Supabase public API (anon key) must not be able to read guest data.
ALTER TABLE "InviteEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Invitee" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InviteTemplate" ENABLE ROW LEVEL SECURITY;

-- Default templates (placeholders: {{name}} {{event}} {{date}} {{time}} {{location}} {{link}} {{attending_link}} {{not_attending_link}} {{rsvp_link}} {{phone}})
-- Both answer links are in the message: one tap records the answer, the guest can change it on the page.
INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "createdAt", "updatedAt")
VALUES (
  'tpl_default_en',
  'Default invitation (English)',
  'EN',
  'Dear {{name}},

You are invited to {{event}}.

Date: {{date}}
Time: {{time}}
Location: {{location}}

Open your invitation:
{{link}}

Attending: {{attending_link}}
Not attending: {{not_attending_link}}

With kind regards,
Luweibdeh Old Residents Association (L.O.R.A)',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "createdAt", "updatedAt")
VALUES (
  'tpl_default_ar',
  'الدعوة الافتراضية (العربية)',
  'AR',
  'عزيزي/عزيزتي {{name}}،

يسرنا دعوتكم إلى {{event}}.

التاريخ: {{date}}
الوقت: {{time}}
المكان: {{location}}

افتحوا دعوتكم:
{{link}}

سأحضر: {{attending_link}}
أعتذر عن الحضور: {{not_attending_link}}

مع خالص التقدير،
جمعية سكان جبل اللويبدة القدامى (لورا)',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

-- ===========================================================================
-- Part 2: automated WhatsApp sending, message status, provider settings
-- ===========================================================================

DO $$ BEGIN
  CREATE TYPE "InviteMessageStatus" AS ENUM ('READY', 'SENT', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Send lock (serialises automated sends per event) and sheet tab of origin
ALTER TABLE "InviteEvent" ADD COLUMN IF NOT EXISTS "sendLockedUntil" TIMESTAMP(3);
ALTER TABLE "Invitee" ADD COLUMN IF NOT EXISTS "sourceTab" TEXT NOT NULL DEFAULT '';

-- Template: active flag and image reference. Images are NOT stored in the
-- database: they live in Google Drive (mediaDriveId) or at a pasted URL.
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "mediaUrl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "mediaDriveId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "mediaName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "mediaMimeType" TEXT NOT NULL DEFAULT '';

-- At most one active template per language
CREATE UNIQUE INDEX IF NOT EXISTS "InviteTemplate_language_active_key"
  ON "InviteTemplate"("language") WHERE "isActive";

-- Make the seeded defaults active when a language has no active template yet
UPDATE "InviteTemplate" t SET "isActive" = true
WHERE t."id" IN ('tpl_default_en', 'tpl_default_ar')
  AND NOT EXISTS (SELECT 1 FROM "InviteTemplate" o WHERE o."language" = t."language" AND o."isActive");

-- InviteMessage: one current outgoing message per guest
CREATE TABLE IF NOT EXISTS "InviteMessage" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "inviteeId" TEXT NOT NULL,
    "templateId" TEXT,
    "body" TEXT NOT NULL,
    "status" "InviteMessageStatus" NOT NULL DEFAULT 'READY',
    "provider" TEXT NOT NULL DEFAULT '',
    "providerMessageId" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "recipientName" TEXT NOT NULL DEFAULT '',
    "recipientPhone" TEXT NOT NULL DEFAULT '',
    "recipientSnapshotAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InviteMessage_inviteeId_key" ON "InviteMessage"("inviteeId");
CREATE INDEX IF NOT EXISTS "InviteMessage_eventId_status_idx" ON "InviteMessage"("eventId", "status");

DO $$ BEGIN
  ALTER TABLE "InviteMessage" ADD CONSTRAINT "InviteMessage_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "InviteEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "InviteMessage" ADD CONSTRAINT "InviteMessage_inviteeId_fkey"
    FOREIGN KEY ("inviteeId") REFERENCES "Invitee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "InviteMessage" ADD CONSTRAINT "InviteMessage_templateId_fkey"
    FOREIGN KEY ("templateId") REFERENCES "InviteTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- InviteSettings: single row. The *Enc columns hold AES-256-GCM ciphertext
-- written by the application ("v1:" + base64url). No plaintext secret is stored.
CREATE TABLE IF NOT EXISTS "InviteSettings" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "provider" TEXT NOT NULL DEFAULT 'manual',
    "graphVersion" TEXT NOT NULL DEFAULT 'v23.0',
    "phoneNumberId" TEXT NOT NULL DEFAULT '',
    "senderPhone" TEXT NOT NULL DEFAULT '',
    "bridgeUrl" TEXT NOT NULL DEFAULT '',
    "openwaApiUrl" TEXT NOT NULL DEFAULT '',
    "accessTokenEnc" TEXT NOT NULL DEFAULT '',
    "bridgeTokenEnc" TEXT NOT NULL DEFAULT '',
    "openwaApiKeyEnc" TEXT NOT NULL DEFAULT '',
    "verifyTokenEnc" TEXT NOT NULL DEFAULT '',
    "appSecretEnc" TEXT NOT NULL DEFAULT '',
    "inboundSecretEnc" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InviteSettings_single_row" CHECK ("id" = 'main'),
    CONSTRAINT "InviteSettings_provider_check" CHECK ("provider" IN ('manual', 'meta', 'personal', 'openwa'))
);

ALTER TABLE "InviteMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InviteSettings" ENABLE ROW LEVEL SECURITY;

COMMIT;

-- ===========================================================================
-- Part 3: personalised invitation cards (poster with the guest's name on it)
-- ===========================================================================
-- Safe to run more than once. Run this BEFORE deploying the card code.

BEGIN;

-- Template: card switch, image source and layout.
--   cardImageUrl '' = the built-in poster shipped with the app
--                (/invitations/imshi-ta-nimshi.jpg); otherwise an https image
--                URL or a Google Drive file id.
--   cardConfig   JSON of the layout (x, y, align, nameSize, prefixSize,
--                prefixAr, prefixEn, color, shadow, font); '' = defaults.
--                Validated and clamped by the application before storing.
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "cardEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "cardImageUrl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteTemplate" ADD COLUMN IF NOT EXISTS "cardConfig" TEXT NOT NULL DEFAULT '';

-- The two seeded default templates use the built-in poster card.
UPDATE "InviteTemplate" SET "cardEnabled" = true
WHERE "id" IN ('tpl_default_en', 'tpl_default_ar') AND "cardEnabled" = false;

-- Settings: add the card link as a line to the manual click-to-chat text (off by default,
-- the RSVP page already shows the card).
ALTER TABLE "InviteSettings" ADD COLUMN IF NOT EXISTS "includeCardLinkInText" BOOLEAN NOT NULL DEFAULT false;

COMMIT;

-- ===========================================================================
-- Part 4: attending / not attending lists, one-tap answers
-- ===========================================================================
-- No schema change. Databases seeded before this part still have the old
-- single-link wording in the two default templates; this rewrites them so the
-- message offers both answers. Guarded: only while the body still contains
-- {{rsvp_link}} and not {{attending_link}}, so an owner-edited template is
-- never overwritten. Same statements as invitations-rsvp-lists.sql.

BEGIN;

UPDATE "InviteTemplate"
SET "body" = 'Dear {{name}},

The Luweibdeh Old Residents Association (L.O.R.A) warmly invites you to {{event}}.

Date: {{date}}
Location: {{location}}

To reply, tap one link:
Attending: {{attending_link}}
Not attending: {{not_attending_link}}

With kind regards,
L.O.R.A',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'tpl_default_en'
  AND "body" LIKE '%{{rsvp_link}}%'
  AND "body" NOT LIKE '%{{attending_link}}%';

UPDATE "InviteTemplate"
SET "body" = 'عزيزي/عزيزتي {{name}}،

يسر جمعية سكان جبل اللويبدة القدامى (لورا) أن تدعوكم لحضور {{event}}.

التاريخ: {{date}}
المكان: {{location}}

للرد اضغط على أحد الرابطين:
سأحضر: {{attending_link}}
أعتذر عن الحضور: {{not_attending_link}}

مع خالص التقدير،
جمعية سكان جبل اللويبدة القدامى (لورا)',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'tpl_default_ar'
  AND "body" LIKE '%{{rsvp_link}}%'
  AND "body" NOT LIKE '%{{attending_link}}%';

COMMIT;

-- ===========================================================================
-- Part 5: redesign (street card with all event details, {{time}} and {{link}})
-- ===========================================================================
-- Safe to run more than once. Same statements as invitations-redesign.sql.
-- Run this BEFORE deploying the redesign code.

BEGIN;

-- InviteEvent: optional details line (dress code, contact number) drawn on the
-- card and shown on the invitation page, and the card background of this event.
--   cardImage '' = follow the active template; 'builtin:street' = the street
--   card; 'builtin:imshi' = the Imshi ta nimshi poster; otherwise an https
--   image URL or a Google Drive file id. Validated by the application.
ALTER TABLE "InviteEvent" ADD COLUMN IF NOT EXISTS "details" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteEvent" ADD COLUMN IF NOT EXISTS "detailsAr" TEXT NOT NULL DEFAULT '';
ALTER TABLE "InviteEvent" ADD COLUMN IF NOT EXISTS "cardImage" TEXT NOT NULL DEFAULT '';

-- The two seeded defaults: new wording with the time line and the invitation
-- link, only while the body is still exactly the Part 4 wording. An
-- owner-edited template is never touched. Running this twice changes nothing.
UPDATE "InviteTemplate"
SET "body" = 'Dear {{name}},

You are invited to {{event}}.

Date: {{date}}
Time: {{time}}
Location: {{location}}

Open your invitation:
{{link}}

Attending: {{attending_link}}
Not attending: {{not_attending_link}}

With kind regards,
Luweibdeh Old Residents Association (L.O.R.A)',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'tpl_default_en'
  AND "body" = 'Dear {{name}},

The Luweibdeh Old Residents Association (L.O.R.A) warmly invites you to {{event}}.

Date: {{date}}
Location: {{location}}

To reply, tap one link:
Attending: {{attending_link}}
Not attending: {{not_attending_link}}

With kind regards,
L.O.R.A';

UPDATE "InviteTemplate"
SET "body" = 'عزيزي/عزيزتي {{name}}،

يسرنا دعوتكم إلى {{event}}.

التاريخ: {{date}}
الوقت: {{time}}
المكان: {{location}}

افتحوا دعوتكم:
{{link}}

سأحضر: {{attending_link}}
أعتذر عن الحضور: {{not_attending_link}}

مع خالص التقدير،
جمعية سكان جبل اللويبدة القدامى (لورا)',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'tpl_default_ar'
  AND "body" = 'عزيزي/عزيزتي {{name}}،

يسر جمعية سكان جبل اللويبدة القدامى (لورا) أن تدعوكم لحضور {{event}}.

التاريخ: {{date}}
المكان: {{location}}

للرد اضغط على أحد الرابطين:
سأحضر: {{attending_link}}
أعتذر عن الحضور: {{not_attending_link}}

مع خالص التقدير،
جمعية سكان جبل اللويبدة القدامى (لورا)';

COMMIT;

-- ===========================================================================
-- Part 6: the PC sender (WhatsApp from the owner's own PC, pull based)
-- ===========================================================================
-- Safe to run more than once. Run this BEFORE deploying the PC sender code.
-- The same statements are in pc-sender.sql.
-- ORDER MATTERS: the two ALTER TYPE statements stay outside BEGIN / COMMIT and
-- nothing in this part uses the new values 'QUEUED' and 'SENDING' (Postgres
-- does not allow a new enum value to be used in the transaction that added it).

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
