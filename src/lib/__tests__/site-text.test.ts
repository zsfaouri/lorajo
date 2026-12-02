import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

import {
  SITE_TEXT_GROUPS,
  SITE_TEXT_MAX_LENGTH,
  SITE_TEXT_REGISTRY,
  cleanSiteTextValue,
  defaultSiteTexts,
  fillText,
  isSiteTextKey,
  makeT,
  pickTexts,
  resolveSiteTexts,
  siteTextDefault,
} from "@/lib/site-text";
import * as keyLists from "@/lib/site-text-keys";

const root = fileURLToPath(new URL("../../../", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("site text registry", () => {
  it("has an English and an Arabic default for every key, a label and a known group", () => {
    expect(SITE_TEXT_REGISTRY.length).toBeGreaterThan(120);
    for (const def of SITE_TEXT_REGISTRY) {
      expect(typeof def.en, def.key).toBe("string");
      expect(typeof def.ar, def.key).toBe("string");
      expect(def.en.length, def.key).toBeGreaterThan(0);
      expect(def.ar.length, def.key).toBeGreaterThan(0);
      expect(def.label.trim().length, def.key).toBeGreaterThan(3);
      expect(SITE_TEXT_GROUPS, def.key).toContain(def.group);
      expect(def.key, def.key).toMatch(/^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)+$/);
      expect(def.en.length, def.key).toBeLessThanOrEqual(SITE_TEXT_MAX_LENGTH);
    }
  });

  it("has unique keys and uses every group", () => {
    const keys = SITE_TEXT_REGISTRY.map((def) => def.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const group of SITE_TEXT_GROUPS) expect(SITE_TEXT_REGISTRY.some((def) => def.group === group), group).toBe(true);
  });

  it("keeps the wording the site had before (spot checks in both languages)", () => {
    expect(siteTextDefault("header.brandSub", "en")).toBe("Luweibdeh");
    expect(siteTextDefault("header.brandSub", "ar")).toBe("اللويبدة");
    expect(siteTextDefault("header.languageSwitch", "en")).toBe("ar");
    expect(siteTextDefault("header.languageSwitch", "ar")).toBe("en");
    expect(siteTextDefault("nav.joinUs", "ar")).toBe("انضم إلينا");
    expect(siteTextDefault("join.title", "ar")).toBe("Membership Application Form");
    expect(siteTextDefault("join.subtitle", "en")).toBe("طلب إنتساب");
    expect(siteTextDefault("notFound.message", "en")).toBe("This page could not be found.");
    expect(siteTextDefault("footer.copyright", "en")).toBe("©{year} {brand}. All rights reserved.");
  });

  it("has no em dashes or en dashes in labels, help or defaults", () => {
    expect(JSON.stringify(SITE_TEXT_REGISTRY)).not.toMatch(/[—–]/);
  });

  it("every key is read somewhere in the site code, and the code reads no unknown key", () => {
    const code = sourceFiles(`${root}src`)
      .filter((file) => !file.endsWith("/lib/site-text.ts") && !file.endsWith("/lib/site-text-keys.ts"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const used = new Set([...code.matchAll(/"([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)"/g)].map((match) => match[1]));
    expect(SITE_TEXT_REGISTRY.map((def) => def.key).filter((key) => !used.has(key))).toEqual([]);
    const read = [...code.matchAll(/\btexts\[\s*"([^"]+)"\s*\]/g)].map((match) => match[1]);
    expect(read.length).toBeGreaterThan(100);
    expect(read.filter((key) => !isSiteTextKey(key))).toEqual([]);
  });

  it("the key lists handed to client components only contain registry keys", () => {
    const lists = Object.entries(keyLists).filter(([name]) => name.endsWith("_KEYS")) as Array<[string, readonly string[]]>;
    expect(lists.length).toBeGreaterThan(10);
    for (const [name, keys] of lists) {
      expect(keys.length, name).toBeGreaterThan(0);
      expect(keys.filter((key) => !isSiteTextKey(key)), name).toEqual([]);
      expect(new Set(keys).size, name).toBe(keys.length);
    }
  });
});

describe("resolving site texts", () => {
  it("falls back to the default for every missing row", () => {
    expect(resolveSiteTexts("en", [])).toEqual(defaultSiteTexts("en"));
    expect(resolveSiteTexts("ar", [])).toEqual(defaultSiteTexts("ar"));
    expect(Object.keys(defaultSiteTexts("ar"))).toHaveLength(SITE_TEXT_REGISTRY.length);
  });

  it("uses stored rows, including an empty value, and ignores unknown keys and bad values", () => {
    const texts = resolveSiteTexts("en", [
      { key: "header.brand", value: "L.O.R.A" },
      { key: "join.eyebrow", value: "" },
      { key: "no.such.key", value: "x" },
      { key: "join.title", value: 5 },
      { key: "toString", value: "x" },
    ]);
    expect(texts["header.brand"]).toBe("L.O.R.A");
    expect(texts["join.eyebrow"]).toBe("");
    expect(texts["join.title"]).toBe("Membership Application Form");
    expect("no.such.key" in texts).toBe(false);
    expect(Object.keys(texts)).toHaveLength(SITE_TEXT_REGISTRY.length);
  });

  it("fills placeholders and leaves unknown ones alone", () => {
    expect(fillText("©{year} {brand}. All rights reserved.", { year: 2026, brand: "LORA" })).toBe("©2026 LORA. All rights reserved.");
    expect(fillText("{count} shown {other}", { count: 3 })).toBe("3 shown {other}");
    const t = makeT(defaultSiteTexts("en"));
    expect(t("archive.shown", { count: 12 })).toBe("12 shown");
    expect(t("join.submit")).toBe("Submit application");
    expect(t("founder.ariaReadDetails", { name: "Rana" })).toBe("Rana. Click to read details.");
  });

  it("picks subsets for client components", () => {
    const picked = pickTexts(defaultSiteTexts("ar"), keyLists.HEADER_TEXT_KEYS);
    expect(Object.keys(picked).sort()).toEqual([...keyLists.HEADER_TEXT_KEYS].sort());
    expect(picked["header.brandSub"]).toBe("اللويبدة");
  });

  it("cleans values: control characters out, new lines kept, length clamped", () => {
    expect(cleanSiteTextValue("a\u0000b\u0007c\nd\te")).toBe("abc\nd\te");
    expect(cleanSiteTextValue("x".repeat(5000))).toHaveLength(SITE_TEXT_MAX_LENGTH);
    expect(cleanSiteTextValue("مرحبا")).toBe("مرحبا");
  });
});

describe("site-text.sql", () => {
  const sql = readFileSync(`${root}site-text.sql`, "utf8");

  it("creates the table, the unique index and enables row level security; running it twice is safe", async () => {
    const db = new PGlite();
    await db.exec(`CREATE TYPE "Locale" AS ENUM ('EN', 'AR');`);
    await db.exec(sql);
    await db.exec(`INSERT INTO "SiteText" ("id", "key", "locale", "value", "updatedAt") VALUES ('a', 'header.brand', 'EN', 'LORA', now())`);
    await db.exec(sql);
    const rows = await db.query<{ value: string }>(`SELECT "value" FROM "SiteText"`);
    expect(rows.rows).toEqual([{ value: "LORA" }]);
    await db.exec(`INSERT INTO "SiteText" ("id", "key", "locale", "value", "updatedAt") VALUES ('b', 'header.brand', 'AR', 'لورا', now())`);
    await expect(db.exec(`INSERT INTO "SiteText" ("id", "key", "locale", "value", "updatedAt") VALUES ('c', 'header.brand', 'EN', 'dup', now())`)).rejects.toThrow();
    const rls = await db.query<{ relrowsecurity: boolean }>(`SELECT relrowsecurity FROM pg_class WHERE relname = 'SiteText'`);
    expect(rls.rows[0].relrowsecurity).toBe(true);
    const columns = await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'SiteText' ORDER BY column_name`);
    expect(columns.rows.map((row) => row.column_name)).toEqual(["id", "key", "locale", "updatedAt", "value"]);
    await db.close();
  });

  it("matches the Prisma model and seeds nothing", () => {
    const schema = readFileSync(`${root}prisma/schema.prisma`, "utf8");
    const model = schema.slice(schema.indexOf("model SiteText {"), schema.indexOf("}", schema.indexOf("model SiteText {")));
    for (const part of ["key       String", "locale    Locale", "value     String", "updatedAt DateTime @updatedAt", "@@unique([key, locale])"]) expect(model).toContain(part);
    expect(sql).not.toMatch(/INSERT INTO/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS "SiteText"/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "SiteText_key_locale_key"/);
  });
});
