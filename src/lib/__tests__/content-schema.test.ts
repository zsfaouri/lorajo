import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  MERGED_SOURCES,
  MERGED_WHO_WE_ARE_BLOCKS,
  SECTION_SCHEMAS,
  def,
  defItem,
  defLink,
  defList,
  mergedBlockFields,
  publicPathFor,
  schemaIdFor,
  type FieldDef,
  type SchemaId,
} from "@/lib/content-schema";

const src = fileURLToPath(new URL("../../", import.meta.url));
const read = (file: string) => readFileSync(`${src}${file}`, "utf8");
const fieldsOf = (id: SchemaId) => SECTION_SCHEMAS[id].fields as readonly FieldDef[];

/**
 * Every public component, with the schemas that describe the JSON it reads. The test below reads
 * the component SOURCE, collects every content / settings key it touches and fails when a key is
 * missing from the schema, so a new field can not be added to a component without also appearing
 * in the admin form.
 */
const COMPONENTS: Record<string, SchemaId[]> = {
  "components/cms/merged-who-we-are-page.tsx": ["merged.whoHero", "merged.whoBody", "merged.what"],
  "components/sections/hero-section.tsx": ["hero.default", "hero.centered_minimal", "hero.split_text_image"],
  "components/sections/hero-scrub-section.tsx": ["hero.editorial_fullscreen"],
  "components/sections/video-scroll-hero-section.tsx": ["video_scroll_hero"],
  "components/sections/video-section.tsx": ["video"],
  "components/sections/rich-text-section.tsx": ["rich_text.default", "rich_text.what_we_do_gallery"],
  "components/sections/heritage-story-section.tsx": ["heritage_story"],
  "components/sections/text-marquee-section.tsx": ["text_marquee"],
  "components/sections/gallery-grid-section.tsx": ["gallery_grid"],
  "components/sections/featured-photo-gallery.tsx": ["gallery_masonry"],
  "components/sections/neighborhood-archive-section.tsx": ["neighborhood_archive"],
  "components/sections/image-carousel-section.tsx": ["image_carousel"],
  "components/sections/member-grid-section.tsx": ["member_grid"],
  "components/sections/event-list-section.tsx": ["event_list"],
  "components/sections/announcement-list-section.tsx": ["announcement_list"],
  "components/sections/cta-section.tsx": ["cta"],
  "components/sections/newsletter-section.tsx": ["newsletter_signup"],
  "components/sections/contact-section.tsx": ["contact_form"],
  "components/layout/public-footer.tsx": ["footer"],
};

/** Settings that are numbers or switches, not text or pictures: they stay in Advanced (JSON). */
const NON_TEXT_SETTINGS = new Set(["accentHex", "defaultAspect", "startScale", "overlayOpacity", "enableAnimations", "loop"]);

/** Helpers that read a fixed key. */
const HELPER_KEYS: Array<[RegExp, string]> = [
  [/\bcta\(/, "cta"],
  [/\bimageSrc\(/, "image"],
  [/\blogoSrc\(/, "logo"],
  [/\bbodyParagraphs\(/, "body"],
  [/\bbody\((?:who|what)Body\?\.content\)/, "body"],
  [/\bimages\(whatBody\?\.content\)/, "images"],
];

function keysRead(source: string) {
  const content = new Set<string>();
  const settings = new Set<string>();
  // text(content, "key"...), label(hero?.content, "key"...), sectionText(section, "key"...), getText(section.content, "key"...), stringArray(content, "key")
  for (const match of source.matchAll(/\b(?:text|label|sectionText|getText|stringArray)\(\s*[\w.?]+\s*,\s*"([\w.]+)"/g)) content.add(match[1]);
  // section.content.key and content.key
  for (const match of source.matchAll(/\bcontent\??\.(\w+)\b/g)) content.add(match[1]);
  for (const match of source.matchAll(/\bcontent\??\[\s*"([\w.]+)"\s*\]/g)) content.add(match[1]);
  // footer: getSocialString(content, "instagram")
  for (const match of source.matchAll(/getSocialString\(\s*content\s*,\s*"(\w+)"/g)) content.add(`socialLinks.${match[1]}`);
  // settings
  for (const match of source.matchAll(/\bsettings\.(\w+)\b/g)) settings.add(match[1]);
  for (const match of source.matchAll(/\b(?:getStringSetting|getNumberSetting|numberSetting)\(\s*[\w.]+\s*,\s*"(\w+)"/g)) settings.add(match[1]);
  for (const [pattern, key] of HELPER_KEYS) if (pattern.test(source)) content.add(key);
  // JS members of the object itself, not keys.
  for (const noise of ["length", "trim", "socialLinks"]) content.delete(noise);
  return { content, settings };
}

describe("content schema covers what the components read", () => {
  for (const [file, schemaIds] of Object.entries(COMPONENTS)) {
    it(`${file}: every content and settings key is in the schema`, () => {
      const { content, settings } = keysRead(read(file));
      const known = schemaIds.flatMap((id) => fieldsOf(id));
      const contentKeys = new Set(known.filter((field) => (field.store ?? "content") === "content").map((field) => field.key));
      const settingsKeys = new Set(known.filter((field) => field.store === "settings").map((field) => field.key));
      expect([...content].filter((key) => !contentKeys.has(key))).toEqual([]);
      expect([...settings].filter((key) => !settingsKeys.has(key) && !NON_TEXT_SETTINGS.has(key))).toEqual([]);
      // The component must actually read something, or the patterns above have gone stale.
      expect(content.size + settings.size).toBeGreaterThan(0);
    });
  }

  it("every section component rendered by the section renderer is checked above", () => {
    const renderer = read("components/cms/section-renderer.tsx");
    const imported = [...renderer.matchAll(/from "@\/components\/sections\/([\w-]+)"/g)].map((match) => `components/sections/${match[1]}.tsx`);
    const viaWrapper: Record<string, string> = { "components/sections/gallery-collections-section.tsx": "components/sections/featured-photo-gallery.tsx" };
    const unchecked = imported
      .filter((file) => file !== "components/sections/section-frame.tsx")
      .map((file) => viaWrapper[file] ?? file)
      .filter((file) => !(file in COMPONENTS));
    expect(unchecked).toEqual([]);
  });

  it("every section type the renderer handles has a schema", () => {
    const renderer = read("components/cms/section-renderer.tsx");
    const types = [...renderer.matchAll(/case "(\w+)":/g)].map((match) => match[1]);
    expect(types.length).toBeGreaterThan(10);
    expect(types.filter((type) => schemaIdFor(type, "default") === null)).toEqual([]);
  });

  it("no component keeps a hardcoded text fallback for a content read", () => {
    // After the refactor a default is always `def(...)`, a site text or an empty string, never a new literal.
    const offenders: string[] = [];
    for (const file of Object.keys(COMPONENTS)) {
      const source = read(file);
      for (const match of source.matchAll(/\b(?:text|label|sectionText|getText)\(\s*[\w.?]+\s*,\s*"[\w.]+"\s*,\s*"([^"]+)"\s*\)/g)) offenders.push(`${file}: ${match[1]}`);
    }
    expect(offenders).toEqual([]);
  });
});

describe("content schema shape", () => {
  it("every field has a label, a known kind and a default of the right type", () => {
    for (const [id, schema] of Object.entries(SECTION_SCHEMAS)) {
      expect(schema.label.length, id).toBeGreaterThan(0);
      expect(schema.appearsAs.length, id).toBeGreaterThan(0);
      const keys = new Set<string>();
      for (const field of schema.fields as readonly FieldDef[]) {
        const where = `${id}.${field.key}`;
        expect(keys.has(`${field.store ?? "content"}:${field.key}`), where).toBe(false);
        keys.add(`${field.store ?? "content"}:${field.key}`);
        expect(field.label.length, where).toBeGreaterThan(0);
        if (field.kind === "text" || field.kind === "textarea" || field.kind === "image") expect(typeof field.default, where).toBe("string");
        if (field.kind === "paragraphs") expect(Array.isArray(field.default), where).toBe(true);
        if (field.kind === "link") expect(field.default, where).toEqual({ label: expect.any(String), href: expect.any(String) });
        if (field.kind === "list") {
          expect(Array.isArray(field.default), where).toBe(true);
          expect(field.itemFields?.length, where).toBeGreaterThan(0);
        }
      }
    }
  });

  it("the defaults of the proven example are in the schema", () => {
    expect(def("merged.whoBody", "title")).toBe("A neighborhood association for memory, care, and continuity.");
    expect(def("merged.whoBody", "identityEyebrow")).toBe("01 / Identity");
    expect(def("merged.whoHero", "heroTitle")).toBe("L.O.R.A");
    expect(defLink("merged.whoHero", "cta")).toEqual({ label: "Who we are", href: "#identity" });
    expect(defList("merged.what", "images")).toHaveLength(6);
    expect(defItem("merged.what", "images", "alt")).toBe("LORA image");
    expect(defList("hero.editorial_fullscreen", "heroScrubFrames")).toHaveLength(8);
  });

  it("defList returns fresh copies", () => {
    const first = defList<"merged.what", { src: string }>("merged.what", "images");
    first[0].src = "changed";
    expect(defList<"merged.what", { src: string }>("merged.what", "images")[0].src).not.toBe("changed");
  });

  it("picks the schema by type and variant", () => {
    expect(schemaIdFor("hero", "centered_minimal")).toBe("hero.centered_minimal");
    expect(schemaIdFor("hero", "anything-else")).toBe("hero.default");
    expect(schemaIdFor("rich_text", "what_we_do_gallery")).toBe("rich_text.what_we_do_gallery");
    expect(schemaIdFor("rich_text", "editorial_body")).toBe("rich_text.default");
    expect(schemaIdFor("image_text", "x")).toBe("heritage_story");
    expect(schemaIdFor("stats", "x")).toBeNull();
    expect(schemaIdFor("merged.whoHero", "x")).toBeNull();
    expect(schemaIdFor("footer", "x")).toBeNull();
  });
});

describe("merged Who we are page", () => {
  it("every block lists fields that exist, and every field of the three sources is in exactly one block", () => {
    const seen = new Map<string, string>();
    for (const block of MERGED_WHO_WE_ARE_BLOCKS) {
      expect(mergedBlockFields(block)).toHaveLength(block.keys.length);
      for (const key of block.keys) {
        const id = `${block.source}:${key}`;
        expect(seen.has(id), `${id} is in ${seen.get(id)} and ${block.id}`).toBe(false);
        seen.set(id, block.id);
      }
    }
    for (const [sourceId, source] of Object.entries(MERGED_SOURCES)) {
      for (const field of fieldsOf(source.schema)) expect(seen.has(`${sourceId}:${field.key}`), `${sourceId}.${field.key} is not shown in any block`).toBe(true);
    }
  });

  it("the blocks are in the visual order of the public page", () => {
    const page = read("components/cms/merged-who-we-are-page.tsx");
    const markers: Record<string, string> = { banner: "lora-merged-hero\"", statement: "lora-merged-manifesto", identity: "identityEyebrow", work: "workEyebrow", members: "membersEyebrow", closing: "ctaEyebrow" };
    const jsx = page.slice(page.indexOf("return ("));
    const positions = MERGED_WHO_WE_ARE_BLOCKS.filter((block) => block.id in markers).map((block) => jsx.indexOf(markers[block.id]));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("knows which addresses open the merged page", () => {
    expect(publicPathFor("en", "who-we-are")).toEqual({ path: "/en/who-we-are" });
    expect(publicPathFor("ar", "what-we-do").path).toBe("/ar/who-we-are");
    expect(publicPathFor("en", "founding-members").path).toBe("/en/who-we-are");
    expect(publicPathFor("en", "photo-gallery")).toEqual({ path: "/en/photo-gallery" });
    // The route file must agree.
    const route = read("app/[locale]/[[...slug]]/page.tsx");
    expect(route).toContain('slug === "what-we-do" || slug === "founding-members"');
    expect(route).toContain('if (slug === "home") redirect(`/${locale}/who-we-are`)');
  });
});

describe("no em dashes in admin-facing schema text", () => {
  it("labels, hints and help", () => {
    const text = JSON.stringify(SECTION_SCHEMAS) + JSON.stringify(MERGED_WHO_WE_ARE_BLOCKS);
    expect(text).not.toMatch(/[—–]/);
  });

  it("new admin and library files", () => {
    const files = [
      "lib/content-schema.ts",
      "lib/content-form.ts",
      "lib/site-text.ts",
      "lib/site-text-keys.ts",
      "lib/site-text-server.ts",
      "lib/page-editor.ts",
      "lib/revalidate.ts",
      "components/admin/field-form.tsx",
      "components/layout/admin-edit-button.tsx",
      "components/layout/admin-edit-link.tsx",
      "app/admin/site-texts/page.tsx",
      "app/admin/pages/[id]/page.tsx",
      "app/admin/edit/page.tsx",
      "app/not-found.tsx",
      "app/api/admin/site-texts/route.ts",
      "app/api/admin/pages/[id]/editor/route.ts",
    ];
    for (const file of files) expect(read(file), file).not.toMatch(/[—–]/);
    expect(readdirSync(`${src}app/admin/site-texts`)).toContain("page.tsx");
  });
});
