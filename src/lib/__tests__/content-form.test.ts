import { describe, expect, it } from "vitest";

import { ContentValidationError, LIMITS, applyPatch, buildPatch, patchIsEmpty, sanitizePatch, sanitizeRawJson, toFormValues } from "@/lib/content-form";
import { FOOTER_LINKS_FIELD, MERGED_WHO_WE_ARE_BLOCKS, SECTION_SCHEMAS, mergedBlockFields, type FieldDef } from "@/lib/content-schema";

const fieldsOf = (id: keyof typeof SECTION_SCHEMAS) => SECTION_SCHEMAS[id].fields as readonly FieldDef[];

/** What the server does with a form save: validate the patch, merge it into the stored JSON. */
function save(fields: readonly FieldDef[], stored: { content: unknown; settings?: unknown }, initial: Record<string, unknown>, current: Record<string, unknown>, resets = new Set<string>()) {
  const patch = sanitizePatch(fields, JSON.parse(JSON.stringify(buildPatch(fields, initial, current, resets))));
  return { content: applyPatch(stored.content, patch.content), settings: applyPatch(stored.settings ?? {}, patch.settings), patch };
}

describe("content -> form -> content round trip", () => {
  const stored = {
    content: {
      title: "L.O.R.A",
      subtitle: "luweibdeh old residents association",
      legacyNote: "kept from an old import",
      nested: { deep: [1, 2, { three: true }] },
      cta: { label: "Read", href: "/en/who-we-are", tracking: "x" },
    },
    settings: { showOldImportedContent: false },
  };

  it("opening a form and saving without changes writes nothing", () => {
    for (const id of Object.keys(SECTION_SCHEMAS) as Array<keyof typeof SECTION_SCHEMAS>) {
      const fields = fieldsOf(id);
      const form = toFormValues(fields, stored.content, stored.settings);
      const patch = buildPatch(fields, form, form);
      expect(patchIsEmpty(patch), id).toBe(true);
      const result = save(fields, stored, form, form);
      expect(result.content, id).toEqual(stored.content);
      expect(result.settings, id).toEqual(stored.settings);
    }
  });

  it("an empty row shows the defaults and still saves nothing until a field is changed", () => {
    const fields = fieldsOf("merged.whoBody");
    const form = toFormValues(fields, {}, {});
    expect(form.title).toBe("A neighborhood association for memory, care, and continuity.");
    expect(form.identityEyebrow).toBe("01 / Identity");
    expect(form.body).toEqual([]);
    expect(save(fields, { content: {} }, form, form).content).toEqual({});
  });

  it("changing one field writes that field only and preserves unknown keys", () => {
    const fields = fieldsOf("merged.whoHero");
    const form = toFormValues(fields, stored.content, stored.settings);
    const result = save(fields, stored, form, { ...form, heroTitle: "LORA Amman" });
    expect(result.content).toEqual({ ...stored.content, heroTitle: "LORA Amman" });
    expect(result.settings).toEqual(stored.settings);
    expect(Object.keys(result.patch.content)).toEqual(["heroTitle"]);
  });

  it("a body stored as one string is shown as one paragraph and is not rewritten unless edited", () => {
    const fields = fieldsOf("rich_text.default");
    const content = { body: "One paragraph", other: 1 };
    const form = toFormValues(fields, content, {});
    expect(form.body).toEqual(["One paragraph"]);
    expect(save(fields, { content }, form, form).content).toEqual(content);
    expect(save(fields, { content }, form, { body: ["One paragraph", "Two"] }).content).toEqual({ body: ["One paragraph", "Two"], other: 1 });
  });

  it("reset removes the key so the site falls back to the default", () => {
    const fields = fieldsOf("merged.whoBody");
    const content = { title: "Custom", keep: true };
    const form = toFormValues(fields, content, {});
    const defaults = toFormValues(fields, {}, {});
    const result = save(fields, { content }, form, { ...form, title: defaults.title }, new Set(["title"]));
    expect(result.content).toEqual({ keep: true });
  });

  it("settings fields are written to settings, and a field can show another field as its default", () => {
    const fields = fieldsOf("hero.editorial_fullscreen");
    const content = { title: "LORA" };
    const settings = { accentHex: "#01963c", heroScrubFrames: ["/a.jpg", { src: "/b.jpg" }] };
    const form = toFormValues(fields, content, settings);
    expect(form.titleTop).toBe("LORA");
    expect(form.heroScrubFrames).toEqual(["/a.jpg", "/b.jpg"]);
    const result = save(fields, { content, settings }, form, { ...form, titleBottom: "AMMAN" });
    expect(result.content).toEqual(content);
    expect(result.settings).toEqual({ ...settings, titleBottom: "AMMAN" });
  });

  it("list items keep only schema sub-fields and drop empty ones", () => {
    const fields = fieldsOf("gallery_grid");
    const form = toFormValues(fields, { items: [{ src: "/a.jpg", alt: "A" }] }, {});
    expect(form.items).toEqual([{ src: "/a.jpg", alt: "A", caption: "" }]);
    const next = { ...form, items: [{ src: "/a.jpg", alt: "A", caption: "Paris Square" }, { src: "", alt: "", caption: "", evil: "x" }] };
    const result = save(fields, { content: { title: "T" } }, form, next);
    expect(result.content).toEqual({ title: "T", items: [{ src: "/a.jpg", alt: "A", caption: "Paris Square" }, {}] });
  });

  it("dotted keys reach nested objects (footer social links) and keep their neighbours", () => {
    const fields = fieldsOf("footer");
    const content = { text: "About", socialLinks: { instagram: "https://instagram.com/x", tiktok: "kept" } };
    const form = toFormValues(fields, content, {});
    expect(form["socialLinks.instagram"]).toBe("https://instagram.com/x");
    const result = save(fields, { content }, form, { ...form, "socialLinks.x": "https://x.com/lora" });
    expect(result.content).toEqual({ text: "About", socialLinks: { instagram: "https://instagram.com/x", tiktok: "kept", x: "https://x.com/lora" } });
  });

  it("merged blocks share one stored section without overwriting each other", () => {
    const banner = MERGED_WHO_WE_ARE_BLOCKS.find((block) => block.id === "banner")!;
    const closing = MERGED_WHO_WE_ARE_BLOCKS.find((block) => block.id === "closing")!;
    let content: Record<string, unknown> = { title: "L.O.R.A" };
    for (const [block, key, value] of [[banner, "scrollHint", "Scroll"], [closing, "ctaEyebrow", "Next"]] as const) {
      const fields = mergedBlockFields(block);
      const form = toFormValues(fields, content, {});
      content = save(fields, { content }, form, { ...form, [key]: value }).content;
    }
    expect(content).toEqual({ title: "L.O.R.A", scrollHint: "Scroll", ctaEyebrow: "Next" });
  });
});

describe("server-side validation of a patch", () => {
  const fields = fieldsOf("cta");

  it("rejects keys that are not in the schema, in either store", () => {
    expect(() => sanitizePatch(fields, { content: { pageId: "x" } })).toThrow(ContentValidationError);
    expect(() => sanitizePatch(fields, { settings: { title: "x" } })).toThrow(/Unknown field/);
    expect(() => sanitizePatch(fields, { content: { __proto__: "x", constructor: "y" } })).toThrow(ContentValidationError);
    expect(() => sanitizePatch(fields, "nope")).toThrow(ContentValidationError);
    expect(() => sanitizePatch(fields, { content: [] })).toThrow(ContentValidationError);
  });

  it("rejects wrong types", () => {
    expect(() => sanitizePatch(fields, { content: { title: 5 } })).toThrow(/must be text/);
    expect(() => sanitizePatch(fields, { content: { cta: "x" } })).toThrow(ContentValidationError);
    expect(() => sanitizePatch(fieldsOf("rich_text.default"), { content: { body: "x" } })).toThrow(/must be a list/);
    expect(() => sanitizePatch(fieldsOf("gallery_grid"), { content: { items: ["x"] } })).toThrow(ContentValidationError);
  });

  it("clamps lengths, strips control characters and flattens single-line text", () => {
    const out = sanitizePatch(fields, { content: { title: `A\u0000B\nC${"x".repeat(2000)}`, body: `line 1\nline 2${"y".repeat(9000)}` } });
    expect((out.content.title as string).startsWith("AB C")).toBe(true);
    expect((out.content.title as string).length).toBe(LIMITS.text);
    expect((out.content.body as string).startsWith("line 1\nline 2")).toBe(true);
    expect((out.content.body as string).length).toBe(LIMITS.textarea);
  });

  it("limits list sizes and drops blank paragraphs", () => {
    const body = Array.from({ length: 300 }, (_, i) => (i % 2 ? "   " : `p${i}`));
    const out = sanitizePatch(fieldsOf("rich_text.default"), { content: { body } });
    expect((out.content.body as string[]).length).toBe(LIMITS.items / 2);
    const items = Array.from({ length: 300 }, () => ({ src: "/a.jpg" }));
    expect((sanitizePatch(fieldsOf("gallery_grid"), { content: { items } }).content.items as unknown[]).length).toBe(LIMITS.items);
  });

  it("only accepts safe links and image addresses", () => {
    expect(() => sanitizePatch(fields, { content: { cta: { label: "Go", href: "javascript:alert(1)" } } })).toThrow(/must start with/);
    expect(() => sanitizePatch(fields, { content: { cta: { label: "Go", href: "//evil.example" } } })).toThrow(ContentValidationError);
    expect(() => sanitizePatch(fieldsOf("heritage_story"), { content: { image: "data:text/html,x" } })).toThrow(ContentValidationError);
    for (const href of ["/en/photo-gallery", "#identity", "https://lorajo.org", "mailto:info@lorajo.org", "tel:+962779306500", ""]) {
      expect(sanitizePatch(fields, { content: { cta: { label: "Go", href } } }).content.cta).toEqual({ label: "Go", href });
    }
    expect(sanitizePatch(fieldsOf("heritage_story"), { content: { image: "https://res.cloudinary.com/x/y.jpg" } }).content.image).toBe("https://res.cloudinary.com/x/y.jpg");
    expect(() => sanitizePatch([FOOTER_LINKS_FIELD], { content: { links: [{ label: "x", href: "y", extra: 1 }] } })).not.toThrow();
  });

  it("null means remove", () => {
    expect(sanitizePatch(fields, { content: { title: null } })).toEqual({ content: { title: null }, settings: {} });
    expect(applyPatch({ title: "x", keep: 1 }, { title: null })).toEqual({ keep: 1 });
  });
});

describe("Advanced (JSON) input", () => {
  it("accepts a plain object and drops prototype keys", () => {
    const raw = JSON.parse('{"a":1,"__proto__":{"polluted":true},"b":{"constructor":1,"c":[{"prototype":2,"d":3}]}}');
    expect(sanitizeRawJson(raw)).toEqual({ a: 1, b: { c: [{ d: 3 }] } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects non-objects, oversized and over-nested input", () => {
    expect(() => sanitizeRawJson([1])).toThrow(ContentValidationError);
    expect(() => sanitizeRawJson("x")).toThrow(ContentValidationError);
    expect(() => sanitizeRawJson({ big: "x".repeat(LIMITS.rawJsonChars) })).toThrow(/too large/);
    let deep: Record<string, unknown> = {};
    const top = deep;
    for (let i = 0; i < 30; i++) {
      deep.a = {};
      deep = deep.a as Record<string, unknown>;
    }
    expect(() => sanitizeRawJson(top)).toThrow(/nested/);
  });
});
