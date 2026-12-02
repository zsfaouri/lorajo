-- LORA Site texts: raw SQL migration (Supabase SQL editor or psql).
-- Safe to run more than once. Matches the Prisma model SiteText in prisma/schema.prisma.
-- Run this BEFORE deploying the code (the code also works while the table is missing: every
-- text then shows its built-in default and the admin page "Site texts" reports the missing table).
--
-- No seed rows are needed: the default wording of every text lives in the code
-- (src/lib/site-text.ts). A row in this table overrides one text for one language.
-- The "Locale" enum (EN, AR) already exists and is reused.

BEGIN;

CREATE TABLE IF NOT EXISTS "SiteText" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "locale" "Locale" NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteText_pkey" PRIMARY KEY ("id")
);

-- One value per text and language.
CREATE UNIQUE INDEX IF NOT EXISTS "SiteText_key_locale_key" ON "SiteText"("key", "locale");

-- Row level security, like the other tables: the app connects with a server-side database role,
-- so the Supabase public API (anon key) gets no access to this table. No policies are needed.
ALTER TABLE "SiteText" ENABLE ROW LEVEL SECURITY;

COMMIT;
