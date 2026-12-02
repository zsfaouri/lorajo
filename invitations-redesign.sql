-- LORA Invitations: redesign (fifth pass). Only the new statements; the full
-- invitations.sql carries the same statements as Part 5.
-- Safe to run more than once (Supabase SQL editor or psql).
-- Run this BEFORE deploying the redesign code.
--
--  1. Three new columns on InviteEvent: details, detailsAr, cardImage.
--  2. Guarded rewrite of the two default templates: adds the time line and the
--     invitation link. Only a default whose body is still byte for byte the
--     previous wording is rewritten; anything you edited is left as it is.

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
