-- LORA Invitations and RSVP: raw SQL migration (Supabase SQL editor or psql).
-- Safe to run more than once. Matches the Prisma models InviteEvent, Invitee,
-- InviteTemplate in prisma/schema.prisma. Run this BEFORE deploying the code.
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

-- Default templates (placeholders: {{name}} {{event}} {{date}} {{location}} {{rsvp_link}})
INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "createdAt", "updatedAt")
VALUES (
  'tpl_default_en',
  'Default invitation (English)',
  'EN',
  'Dear {{name}},

The Luweibdeh Old Residents Association (L.O.R.A) warmly invites you to {{event}}.

Date: {{date}}
Location: {{location}}

Please let us know whether you can join us:
{{rsvp_link}}

With kind regards,
L.O.R.A',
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

يسر جمعية سكان جبل اللويبدة القدامى (لورا) أن تدعوكم لحضور {{event}}.

التاريخ: {{date}}
المكان: {{location}}

نرجو تأكيد حضوركم أو الاعتذار عبر الرابط التالي:
{{rsvp_link}}

مع خالص التقدير،
جمعية سكان جبل اللويبدة القدامى (لورا)',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

COMMIT;
