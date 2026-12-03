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
const PC_SQL = readFileSync(`${root}pc-sender.sql`, "utf8");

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

describe("pc-sender.sql (the PC sender: queue states, lease columns, agent columns, provider 'pc')", () => {
  // The schema as it is in production before this change: invitations.sql up to and including Part 5.
  const part6At = FULL_SQL.indexOf("-- Part 6: the PC sender");
  const CURRENT_SQL = FULL_SQL.slice(0, FULL_SQL.lastIndexOf("-- ====", part6At));
  const noComments = (sql: string) => sql.replace(/--[^\n]*/g, "");

  const enumValues = async (db: PGlite) =>
    (await db.query<{ v: string }>(`SELECT e.enumlabel AS v FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'InviteMessageStatus' ORDER BY e.enumsortorder`)).rows.map((r) => r.v);
  const columns = async (db: PGlite, table: string) =>
    Object.fromEntries(
      (await db.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = $1`, [table])).rows.map((r) => [r.column_name, r]),
    );
  const providerCheck = async (db: PGlite) =>
    (await db.query<{ def: string }>(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'InviteSettings_provider_check'`)).rows.map((r) => r.def);

  it("the split test fixture really is the schema before the PC sender", () => {
    expect(part6At).toBeGreaterThan(0);
    expect(CURRENT_SQL).toContain("-- Part 5");
    expect(CURRENT_SQL).not.toContain("QUEUED");
    expect(CURRENT_SQL).not.toContain("agentKeyHash");
  });

  it("ALTER TYPE comes first, outside BEGIN / COMMIT, and the script never uses the new values", () => {
    const sql = noComments(PC_SQL);
    const statements = sql.split(";").map((s) => s.trim()).filter(Boolean);
    expect(statements[0]).toBe(`ALTER TYPE "InviteMessageStatus" ADD VALUE IF NOT EXISTS 'QUEUED'`);
    expect(statements[1]).toBe(`ALTER TYPE "InviteMessageStatus" ADD VALUE IF NOT EXISTS 'SENDING'`);
    expect(statements[2]).toBe("BEGIN");
    expect(statements[statements.length - 1]).toBe("COMMIT");
    expect(sql.match(/\bBEGIN\b/g)).toHaveLength(1);
    // After the two ALTER TYPE statements the new values do not appear again.
    const rest = statements.slice(2).join(";");
    expect(rest).not.toMatch(/QUEUED|SENDING/);
    expect(rest).not.toMatch(/\bALTER TYPE\b/);
    // Additive only: nothing is deleted, no data is rewritten. The single DROP is the provider check that is re-added.
    expect(sql).not.toMatch(/\b(DELETE|TRUNCATE|UPDATE|INSERT|DROP TABLE|DROP COLUMN|DROP TYPE)\b/i);
    expect(sql.match(/\bDROP\b/gi)).toHaveLength(1);
    expect(sql).toMatch(/DROP CONSTRAINT IF EXISTS "InviteSettings_provider_check"/);
    expect(PC_SQL).not.toContain(String.fromCharCode(0x2014));
    // Part 6 of invitations.sql is the same statements.
    expect(noComments(FULL_SQL.slice(part6At)).replace(/\s+/g, " ").trim()).toBe(sql.replace(/\s+/g, " ").trim());
  });

  it("upgrades the current schema, keeps the data, and a second run changes nothing", async () => {
    const db = await freshDb();
    await db.exec(CURRENT_SQL);
    expect(await enumValues(db)).toEqual(["READY", "SENT", "FAILED"]);
    expect(await providerCheck(db)).toHaveLength(1);
    // Data that exists in production: settings on the old bridge provider, one sent message.
    await db.exec(`
      INSERT INTO "InviteSettings" ("id", "provider", "bridgeUrl") VALUES ('main', 'personal', 'https://bridge.example.org');
      INSERT INTO "InviteEvent" ("id", "title", "status", "updatedAt") VALUES ('event_1', 'Event', 'OPEN', CURRENT_TIMESTAMP);
      INSERT INTO "Invitee" ("id", "eventId", "name", "phone", "token", "updatedAt") VALUES ('inv_1', 'event_1', 'Guest', '962791234567', 'token_1', CURRENT_TIMESTAMP);
      INSERT INTO "InviteMessage" ("id", "eventId", "inviteeId", "body", "status") VALUES ('msg_1', 'event_1', 'inv_1', 'Hello', 'SENT');`);

    await db.exec(PC_SQL);
    const snapshot = async () => ({
      enums: await enumValues(db),
      message: await columns(db, "InviteMessage"),
      settings: await columns(db, "InviteSettings"),
      check: await providerCheck(db),
      rows: (await db.query(`SELECT s."provider", s."bridgeUrl", s."agentKeyHash", s."agentState", s."agentSeenAt", m."status"::text AS status, m."queuedAt", m."leaseUntil" FROM "InviteSettings" s, "InviteMessage" m`)).rows,
      index: (await db.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'InviteMessage_status_queuedAt_idx'`)).rows,
    });
    const first = await snapshot();

    expect(first.enums).toEqual(["READY", "SENT", "FAILED", "QUEUED", "SENDING"]);
    expect(first.message.queuedAt).toMatchObject({ data_type: "timestamp without time zone", is_nullable: "YES" });
    expect(first.message.leaseUntil).toMatchObject({ data_type: "timestamp without time zone", is_nullable: "YES" });
    for (const col of ["agentKeyHash", "agentState", "agentPhone", "agentName", "agentVersion"]) {
      expect(first.settings[col], col).toMatchObject({ data_type: "text", is_nullable: "NO" });
      expect(first.settings[col].column_default, col).toBe("''::text");
    }
    expect(first.settings.agentSeenAt).toMatchObject({ data_type: "timestamp without time zone", is_nullable: "YES" });
    expect(first.check).toHaveLength(1);
    expect(first.check[0]).toContain("'pc'");
    for (const p of ["manual", "meta", "personal", "openwa"]) expect(first.check[0]).toContain(`'${p}'`);
    expect(first.index).toHaveLength(1);
    // Existing data is untouched; the new columns are empty.
    expect(first.rows).toEqual([{ provider: "personal", bridgeUrl: "https://bridge.example.org", agentKeyHash: "", agentState: "", agentSeenAt: null, status: "SENT", queuedAt: null, leaseUntil: null }]);

    await db.exec(PC_SQL);
    expect(await snapshot()).toEqual(first);

    // After the script (a later statement, as the application does it) the new values and the new provider work.
    await db.exec(`UPDATE "InviteSettings" SET "provider" = 'pc'; UPDATE "InviteMessage" SET "status" = 'QUEUED', "queuedAt" = CURRENT_TIMESTAMP; UPDATE "InviteMessage" SET "status" = 'SENDING', "leaseUntil" = CURRENT_TIMESTAMP;`);
    await expect(db.exec(`UPDATE "InviteSettings" SET "provider" = 'telegram'`)).rejects.toThrow(/InviteSettings_provider_check/);
    await expect(db.exec(`UPDATE "InviteSettings" SET "provider" = 'personal'`)).resolves.toBeDefined();
    await db.close();
  });

  it("is safe when a runner wraps the whole script in one transaction", async () => {
    const db = await freshDb();
    await db.exec(CURRENT_SQL);
    // The inner BEGIN only warns inside an open transaction; the script's COMMIT then ends it.
    await db.exec(`BEGIN;\n${PC_SQL}`);
    await db.exec(`BEGIN;\n${PC_SQL}`);
    expect(await enumValues(db)).toEqual(["READY", "SENT", "FAILED", "QUEUED", "SENDING"]);
    expect((await providerCheck(db))[0]).toContain("'pc'");
    await db.exec(`INSERT INTO "InviteSettings" ("id", "provider") VALUES ('main', 'pc')`);
    await db.close();
  });

  it("the full invitations.sql (with Part 6) runs twice on an empty database and ends in the same schema", async () => {
    const fresh = await freshDb();
    await fresh.exec(FULL_SQL);
    await fresh.exec(FULL_SQL);
    const upgraded = await freshDb();
    await upgraded.exec(CURRENT_SQL);
    await upgraded.exec(PC_SQL);
    for (const db of [fresh, upgraded]) {
      expect(await enumValues(db)).toEqual(["READY", "SENT", "FAILED", "QUEUED", "SENDING"]);
      expect((await providerCheck(db))[0]).toContain("'pc'");
    }
    expect(Object.keys(await columns(fresh, "InviteSettings")).sort()).toEqual(Object.keys(await columns(upgraded, "InviteSettings")).sort());
    expect(Object.keys(await columns(fresh, "InviteMessage")).sort()).toEqual(Object.keys(await columns(upgraded, "InviteMessage")).sort());
    await fresh.close();
    await upgraded.close();
  });

  it("the Prisma schema has every column and value the SQL adds", () => {
    const schema = readFileSync(`${root}prisma/schema.prisma`, "utf8");
    const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf("\n}", schema.indexOf(`model ${name} {`)));
    for (const col of ["queuedAt", "leaseUntil"]) expect(model("InviteMessage")).toMatch(new RegExp(`\\b${col}\\s+DateTime\\?`));
    expect(model("InviteMessage")).toContain("@@index([status, queuedAt])");
    for (const col of ["agentKeyHash", "agentState", "agentPhone", "agentName", "agentVersion"]) expect(model("InviteSettings")).toMatch(new RegExp(`\\b${col}\\s+String\\s+@default\\(""\\)`));
    expect(model("InviteSettings")).toMatch(/\bagentSeenAt\s+DateTime\?/);
    const statusEnum = schema.slice(schema.indexOf("enum InviteMessageStatus {"), schema.indexOf("}", schema.indexOf("enum InviteMessageStatus {")));
    expect(statusEnum.replace(/\/\/\/[^\n]*/g, "").match(/\b[A-Z]+\b/g)).toEqual(["READY", "SENT", "FAILED", "QUEUED", "SENDING"]);
  });
});
