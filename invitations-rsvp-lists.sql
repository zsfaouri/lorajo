-- LORA invitations: default message templates offer both answers.
--
-- Rewrites the body of the two seeded default templates (tpl_default_en,
-- tpl_default_ar) so the WhatsApp message itself carries an "Attending" link
-- and a "Not attending" link ({{attending_link}} / {{not_attending_link}}).
-- One tap on a link records the answer; the guest can still change it.
--
-- Idempotent and safe: a template is rewritten only while its body still
-- contains the old single {{rsvp_link}} and does not yet contain
-- {{attending_link}}. A template the owner has edited (or already migrated)
-- is left exactly as it is. Running this file twice changes nothing the
-- second time. No schema change, no other table touched.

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
