import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FALLBACK_TEMPLATES, PART4_TEMPLATES } from "@/lib/invite-template";

/**
 * Runs the real SQL files against an in-process Postgres (PGlite), so the
 * migration and the template rewrite are exercised exactly as the owner would
 * run them in the Supabase SQL editor. No live database is involved.
 */
const root = fileURLToPath(new URL("../../../", import.meta.url));
const FULL_SQL = readFileSync(`${root}invitations.sql`, "utf8");
const LISTS_SQL = readFileSync(`${root}invitations-rsvp-lists.sql`, "utf8");
const REDESIGN_SQL = readFileSync(`${root}invitations-redesign.sql`, "utf8");

const OLD_EN = "Dear {{name}},\n\nPlease let us know whether you can join us:\n{{rsvp_link}}\n\nL.O.R.A";
const OLD_AR = "عزيزي/عزيزتي {{name}}،\n\nنرجو تأكيد حضوركم أو الاعتذار عبر الرابط التالي:\n{{rsvp_link}}";

async function freshDb() {
  const db = new PGlite();
  // The site schema already has the Locale enum; the migration reuses it.
  await db.exec(`CREATE TYPE "Locale" AS ENUM ('EN', 'AR');`);
  return db;
}

type Row = { id: string; body: string; updatedAt: string | Date };
async function templates(db: PGlite): Promise<Record<string, Row>> {
  const r = await db.query<Row>(`SELECT "id", "body", "updatedAt" FROM "InviteTemplate" ORDER BY "id"`);
  return Object.fromEntries(r.rows.map((row) => [row.id, row]));
}
const stamp = (v: string | Date) => (v instanceof Date ? v.toISOString() : String(v));

describe("invitations-rsvp-lists.sql (default templates offer both answers)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    // A database seeded before this change: only the table, no Part 4.
    await db.exec(`
      CREATE TABLE "InviteTemplate" (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "language" "Locale" NOT NULL DEFAULT 'EN',
        "body" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      );`);
    await db.query(`INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "updatedAt") VALUES ($1, $2, $3, $4, '2026-01-01T00:00:00Z')`, ["tpl_default_en", "Default (EN)", "EN", OLD_EN]);
    // Owner already edited the Arabic default and put the two links in it herself.
    await db.query(`INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "updatedAt") VALUES ($1, $2, $3, $4, '2026-01-01T00:00:00Z')`, [
      "tpl_default_ar",
      "Default (AR)",
      "AR",
      "نص معدل {{name}} {{rsvp_link}} سأحضر: {{attending_link}} أعتذر: {{not_attending_link}}",
    ]);
    // A custom template that still uses the single link: not a default, must stay as it is.
    await db.query(`INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "updatedAt") VALUES ($1, $2, $3, $4, '2026-01-01T00:00:00Z')`, ["tpl_custom", "Board members", "EN", OLD_EN]);
  });
  afterAll(async () => {
    await db.close();
  });

  it("the file is a guarded UPDATE only: no schema change, no delete, no insert", () => {
    const sql = LISTS_SQL.replace(/--[^\n]*/g, "");
    expect(sql).not.toMatch(/\b(CREATE|ALTER|DROP|DELETE|INSERT|TRUNCATE)\b/i);
    expect(sql.match(/\bUPDATE\b/gi)).toHaveLength(2);
    expect(sql).toContain(`"body" LIKE '%{{rsvp_link}}%'`);
    expect(sql).toContain(`"body" NOT LIKE '%{{attending_link}}%'`);
    expect(LISTS_SQL).not.toContain(String.fromCharCode(0x2014));
  });

  it("first run rewrites only the untouched default; second run changes nothing", async () => {
    const before = await templates(db);
    await db.exec(LISTS_SQL);
    const after1 = await templates(db);

    expect(after1.tpl_default_en.body).toBe(PART4_TEMPLATES.EN);
    expect(after1.tpl_default_en.body).toContain("Attending: {{attending_link}}");
    expect(after1.tpl_default_en.body).toContain("Not attending: {{not_attending_link}}");
    expect(after1.tpl_default_en.body).not.toContain("{{rsvp_link}}");
    expect(stamp(after1.tpl_default_en.updatedAt)).not.toBe(stamp(before.tpl_default_en.updatedAt));

    // Edited default and custom template: byte for byte the same, timestamp untouched.
    expect(after1.tpl_default_ar.body).toBe(before.tpl_default_ar.body);
    expect(stamp(after1.tpl_default_ar.updatedAt)).toBe(stamp(before.tpl_default_ar.updatedAt));
    expect(after1.tpl_custom.body).toBe(OLD_EN);
    expect(stamp(after1.tpl_custom.updatedAt)).toBe(stamp(before.tpl_custom.updatedAt));

    await db.exec(LISTS_SQL);
    const after2 = await templates(db);
    for (const id of ["tpl_default_en", "tpl_default_ar", "tpl_custom"]) {
      expect(after2[id].body).toBe(after1[id].body);
      expect(stamp(after2[id].updatedAt)).toBe(stamp(after1[id].updatedAt));
    }
  });

  it("rewrites an untouched Arabic default to the new wording", async () => {
    const db2 = await freshDb();
    await db2.exec(`CREATE TABLE "InviteTemplate" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "language" "Locale" NOT NULL, "body" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await db2.query(`INSERT INTO "InviteTemplate" ("id", "name", "language", "body") VALUES ('tpl_default_ar', 'x', 'AR', $1)`, [OLD_AR]);
    await db2.exec(LISTS_SQL);
    const rows = await templates(db2);
    expect(rows.tpl_default_ar.body).toBe(PART4_TEMPLATES.AR);
    await db2.close();
  });
});

describe("invitations.sql (full migration)", () => {
  it("runs twice on an empty database and seeds defaults with both answer links", async () => {
    const db = await freshDb();
    await db.exec(FULL_SQL);
    await db.exec(FULL_SQL);
    const rows = await templates(db);
    expect(Object.keys(rows).sort()).toEqual(["tpl_default_ar", "tpl_default_en"]);
    expect(rows.tpl_default_en.body).toBe(FALLBACK_TEMPLATES.EN);
    expect(rows.tpl_default_ar.body).toBe(FALLBACK_TEMPLATES.AR);
    const cols = await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Invitee'`);
    expect(cols.rows.map((c) => c.column_name)).toEqual(expect.arrayContaining(["respondedAt", "rsvp", "partySize", "note"]));
    await db.close();
  }, 30_000);

  it("Part 4 then Part 5 upgrade a database seeded with the old single-link defaults", async () => {
    const db = await freshDb();
    // Seed with the first-pass wording (single link), then run the current file on top of it.
    const seedEnd = FULL_SQL.indexOf("-- Part 2");
    const old = FULL_SQL.slice(0, seedEnd).replace(FALLBACK_TEMPLATES.EN, OLD_EN).replace(FALLBACK_TEMPLATES.AR, OLD_AR);
    expect(old).toContain(OLD_EN);
    expect(old).toContain(OLD_AR);
    await db.exec(old);
    const seeded = await templates(db);
    expect(seeded.tpl_default_en.body).toContain("{{rsvp_link}}");
    await db.exec(FULL_SQL);
    const rows = await templates(db);
    expect(rows.tpl_default_en.body).toBe(FALLBACK_TEMPLATES.EN);
    expect(rows.tpl_default_ar.body).toBe(FALLBACK_TEMPLATES.AR);
    await db.close();
  }, 30_000);

  it("Part 5 adds the event columns and rewrites a Part 4 default; the full file carries the same statements", async () => {
    const db = await freshDb();
    // A database at the Part 4 state: the whole file minus Part 5.
    await db.exec(FULL_SQL.slice(0, FULL_SQL.indexOf("-- Part 5")).replace(FALLBACK_TEMPLATES.EN, PART4_TEMPLATES.EN).replace(FALLBACK_TEMPLATES.AR, PART4_TEMPLATES.AR));
    const before = await templates(db);
    expect(before.tpl_default_en.body).toBe(PART4_TEMPLATES.EN);
    await db.exec(FULL_SQL);
    const rows = await templates(db);
    expect(rows.tpl_default_en.body).toBe(FALLBACK_TEMPLATES.EN);
    expect(rows.tpl_default_ar.body).toBe(FALLBACK_TEMPLATES.AR);
    const cols = await db.query<{ column_name: string; column_default: string }>(`SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'InviteEvent'`);
    const names = cols.rows.map((c) => c.column_name);
    expect(names).toEqual(expect.arrayContaining(["details", "detailsAr", "cardImage"]));
    for (const c of cols.rows.filter((c) => ["details", "detailsAr", "cardImage"].includes(c.column_name))) expect(c.column_default).toBe("''::text");
    await db.close();
  }, 30_000);
});

describe("invitations-redesign.sql (Part 5 standalone)", () => {
  it("is schema additions plus two guarded UPDATEs, with no em dash", () => {
    const sql = REDESIGN_SQL.replace(/--[^\n]*/g, "");
    expect(sql).not.toMatch(/\b(DROP|DELETE|INSERT|TRUNCATE|CREATE)\b/i);
    expect(sql.match(/ADD COLUMN IF NOT EXISTS/g)).toHaveLength(3);
    expect(sql.match(/\bUPDATE\b/gi)).toHaveLength(2);
    expect(REDESIGN_SQL).not.toContain(String.fromCharCode(0x2014));
  });

  it("rewrites only a default that still has the Part 4 wording, twice gives the same result, and leaves edited templates alone", async () => {
    const db = await freshDb();
    await db.exec(`
      CREATE TABLE "InviteEvent" ("id" TEXT PRIMARY KEY, "title" TEXT NOT NULL);
      CREATE TABLE "InviteTemplate" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "language" "Locale" NOT NULL DEFAULT 'EN', "body" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
      INSERT INTO "InviteEvent" ("id", "title") VALUES ('ev1', 'Walk');`);
    const insert = (id: string, lang: string, body: string) => db.query(`INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "updatedAt") VALUES ($1, 'x', $2, $3, '2026-01-01T00:00:00Z')`, [id, lang, body]);
    await insert("tpl_default_en", "EN", PART4_TEMPLATES.EN);
    // Owner edited the Arabic default (one word changed): must be left alone.
    const edited = PART4_TEMPLATES.AR.replace("لورا", "جمعية لورا");
    await insert("tpl_default_ar", "AR", edited);
    // A custom template with the exact Part 4 wording is not a default: untouched.
    await insert("tpl_board", "EN", PART4_TEMPLATES.EN);

    const before = await templates(db);
    await db.exec(REDESIGN_SQL);
    const after1 = await templates(db);
    expect(after1.tpl_default_en.body).toBe(FALLBACK_TEMPLATES.EN);
    expect(stamp(after1.tpl_default_en.updatedAt)).not.toBe(stamp(before.tpl_default_en.updatedAt));
    expect(after1.tpl_default_ar.body).toBe(edited);
    expect(stamp(after1.tpl_default_ar.updatedAt)).toBe(stamp(before.tpl_default_ar.updatedAt));
    expect(after1.tpl_board.body).toBe(PART4_TEMPLATES.EN);

    const ev = await db.query<{ details: string; detailsAr: string; cardImage: string }>(`SELECT "details", "detailsAr", "cardImage" FROM "InviteEvent"`);
    expect(ev.rows[0]).toEqual({ details: "", detailsAr: "", cardImage: "" });

    await db.exec(REDESIGN_SQL);
    const after2 = await templates(db);
    for (const id of ["tpl_default_en", "tpl_default_ar", "tpl_board"]) {
      expect(after2[id].body).toBe(after1[id].body);
      expect(stamp(after2[id].updatedAt)).toBe(stamp(after1[id].updatedAt));
    }
    // An untouched Arabic default is rewritten too.
    const db2 = await freshDb();
    await db2.exec(`CREATE TABLE "InviteEvent" ("id" TEXT PRIMARY KEY); CREATE TABLE "InviteTemplate" ("id" TEXT PRIMARY KEY, "body" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await db2.query(`INSERT INTO "InviteTemplate" ("id", "body") VALUES ('tpl_default_ar', $1)`, [PART4_TEMPLATES.AR]);
    await db2.exec(REDESIGN_SQL);
    expect((await db2.query<{ body: string }>(`SELECT "body" FROM "InviteTemplate"`)).rows[0].body).toBe(FALLBACK_TEMPLATES.AR);
    await db2.close();
    await db.close();
  }, 30_000);
});
