import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/cms/lora-scroll-runtime", () => ({ LoraScrollRuntime: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/en/who-we-are" }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...(rest as Record<string, string>)}>
      {children}
    </a>
  ),
}));

import { JoinUsPage } from "@/components/cms/join-us-page";
import { MergedWhoWeArePage } from "@/components/cms/merged-who-we-are-page";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { applyPatch, buildPatch, sanitizePatch, toFormValues } from "@/lib/content-form";
import { MERGED_WHO_WE_ARE_BLOCKS, mergedBlockFields } from "@/lib/content-schema";
import { fallbackPages } from "@/lib/fallback-data";
import { pickTexts, resolveSiteTexts } from "@/lib/site-text";
import { FOOTER_TEXT_KEYS, FOUNDER_TEXT_KEYS, HEADER_TEXT_KEYS, JOIN_TEXT_KEYS } from "@/lib/site-text-keys";
import type { CmsPage, CmsSection } from "@/types/cms";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const section = (type: string, content: Record<string, unknown>): CmsSection => ({ id: type, type, variant: "x", sortOrder: 0, isVisible: true, content, settings: {} });
const page = (slug: string, sections: CmsSection[]): CmsPage => ({ id: slug, locale: "en", slug, title: slug, status: "PUBLISHED", sections });
const founderTexts = pickTexts(resolveSiteTexts("en", []), FOUNDER_TEXT_KEYS);
const member = { id: "m1", name: "Rana Faouri", slug: "rana", title: null, bio: null, image: null, sortOrder: 1 };

/** Fields the page shows only when something else is missing. */
const FALLBACK_ONLY = new Set(["whoBody.leadFallback", "what.subtitle", "what.heroImageAlt", "what.identityImageAlt", "what.identityImageCaption", "what.workImageAlt", "what.workImageCaption"]);

function renderMerged(hero: Record<string, unknown>, body: Record<string, unknown>, what: Record<string, unknown>, texts = founderTexts) {
  return renderToStaticMarkup(
    <MergedWhoWeArePage locale="en" whoPage={page("who-we-are", [section("hero", hero), section("rich_text", body)])} whatPage={page("what-we-do", [section("rich_text", what)])} members={[member]} founderTexts={texts} />,
  );
}

describe("Who we are page: stored content reaches the page", () => {
  it("with nothing stored it shows the built-in wording (the proven example)", () => {
    const html = text(renderMerged({}, {}, {}));
    for (const expected of [
      "A neighborhood association for memory, care, and continuity.",
      "01 / Identity",
      "02 / What we do",
      "03 / People",
      "Who we are / What we do / Founding members",
      "L.O.R.A",
      "Scroll to explore",
      "2024",
      "Established",
      "Continue",
      "Explore the visual archive.",
      "Photo gallery",
      "Neighborhood archive",
      "Founding member",
    ]) {
      expect(html, expected).toContain(expected);
    }
  });

  it("every text field of every block changes the page when it is saved through the form", () => {
    // Simulates the admin: open each block, type a new value in every text field, save, render.
    const stored: Record<string, Record<string, unknown>> = { whoHero: { title: "L.O.R.A" }, whoBody: { body: ["First paragraph."] }, what: { body: ["Work paragraph."] } };
    const expected: string[] = [];
    for (const block of MERGED_WHO_WE_ARE_BLOCKS) {
      const fields = mergedBlockFields(block);
      const initial = toFormValues(fields, stored[block.source], {});
      const current = { ...initial };
      for (const field of fields) {
        if (field.kind !== "text" && field.kind !== "textarea") continue;
        // Shown only while a photo, a caption or the paragraph list is missing: covered in the next test.
        if (FALLBACK_ONLY.has(`${block.source}.${field.key}`)) continue;
        const value = `EDITED ${block.id} ${field.key}`;
        current[field.key] = value;
        expected.push(value);
      }
      if (block.id === "banner") {
        current.cta = { label: "EDITED banner button", href: "#work" };
        expected.push("EDITED banner button");
      }
      const patch = sanitizePatch(fields, JSON.parse(JSON.stringify(buildPatch(fields, initial, current))));
      stored[block.source] = applyPatch(stored[block.source], patch.content);
    }
    const raw = renderMerged(stored.whoHero, stored.whoBody, stored.what);
    const html = text(raw);
    expect(expected.length).toBe(20);
    for (const value of expected) expect(html, value).toContain(value);
    expect(raw).toContain('href="#work"');
    // The built-in wording is gone where it was replaced.
    for (const gone of ["01 / Identity", "02 / What we do", "03 / People", "Scroll to explore", "Established", "A neighborhood association for memory"]) expect(html, gone).not.toContain(gone);
    // Untouched stored content is still there.
    expect(html).toContain("First paragraph.");
    expect(html).toContain("Work paragraph.");
  });

  it("fallback-only fields and the photo list work", () => {
    const raw = renderMerged({}, { leadFallback: "LEAD" }, { subtitle: "NO PARAGRAPHS YET", images: [{ src: "/one.jpg", alt: "One" }], identityImageAlt: "ALT TWO", identityImageCaption: "CAPTION TWO", workImageAlt: "ALT THREE", workImageCaption: "CAPTION THREE" });
    const html = text(raw);
    expect(html).toContain("LEAD");
    expect(html).toContain("NO PARAGRAPHS YET");
    expect(raw).toContain('src="/one.jpg"');
    expect(raw).toContain('alt="ALT TWO"');
    expect(raw).toContain('alt="ALT THREE"');
    expect(html).toContain("CAPTION TWO");
    expect(html).toContain("CAPTION THREE");
    // Their built-in wording, when nothing is stored and a photo is missing.
    const builtIn = text(renderMerged({}, {}, { images: [{ src: "/one.jpg", alt: "One" }] }));
    expect(builtIn).toContain("Jabal Al-Luweibdeh");
    expect(builtIn).toContain("Community initiatives");
  });

  it("member card texts come from Site texts", () => {
    const texts = pickTexts(resolveSiteTexts("en", [{ key: "founder.defaultTitle", value: "Co-founder" }, { key: "founder.ariaReadDetails", value: "Open {name}" }]), FOUNDER_TEXT_KEYS);
    const raw = renderMerged({}, {}, {}, texts);
    expect(text(raw)).toContain("Co-founder");
    expect(raw).toContain('aria-label="Open Rana Faouri"');
  });

  it("the built-in fallback pages render the same wording as before", () => {
    const html = text(
      renderToStaticMarkup(<MergedWhoWeArePage locale="en" whoPage={fallbackPages.en["who-we-are"]} whatPage={fallbackPages.en["what-we-do"]} members={[]} founderTexts={founderTexts} />),
    );
    expect(html).toContain("Established in 2024 at the initiative of a group of long-time residents");
    expect(html).toContain("What we do ?");
    expect(html).toContain("01 / Identity");
  });
});

describe("header, footer and Join us form: site texts reach the page", () => {
  const nav = [{ id: "n1", label: "WHO WE ARE", path: "/en/who-we-are", sortOrder: 1, isVisible: true }];

  it("header", () => {
    const defaults = renderToStaticMarkup(<PublicHeader locale="ar" navigation={nav} texts={pickTexts(resolveSiteTexts("ar", []), HEADER_TEXT_KEYS)} />);
    expect(text(defaults)).toContain("اللويبدة");
    expect(text(defaults)).toMatch(/\ben\b/);
    const edited = renderToStaticMarkup(
      <PublicHeader locale="en" navigation={nav} texts={pickTexts(resolveSiteTexts("en", [{ key: "header.brand", value: "L.O.R.A" }, { key: "header.brandSub", value: "Amman" }, { key: "header.languageSwitch", value: "عربي" }]), HEADER_TEXT_KEYS)} />,
    );
    expect(text(edited)).toContain("L.O.R.A");
    expect(text(edited)).toContain("Amman");
    expect(text(edited)).toContain("عربي");
    expect(text(edited)).not.toContain("Luweibdeh");
  });

  it("footer", () => {
    const year = new Date().getFullYear();
    const columns = [{ id: "f", title: "LORA", sortOrder: 0, content: {}, links: [] }];
    const defaults = text(renderToStaticMarkup(<PublicFooter columns={columns} navigation={nav} texts={pickTexts(resolveSiteTexts("en", []), FOOTER_TEXT_KEYS)} />));
    expect(defaults).toContain(`©${year} LORA. All rights reserved.`);
    expect(defaults).toContain("Website built by Zworks, Dubai");
    expect(defaults).toContain("Amman, Paris square");
    const edited = text(
      renderToStaticMarkup(
        <PublicFooter columns={columns} navigation={nav} texts={pickTexts(resolveSiteTexts("en", [{ key: "footer.copyright", value: "{brand} {year}. Some rights reserved." }, { key: "footer.credit", value: "" }]), FOOTER_TEXT_KEYS)} />,
      ),
    );
    expect(edited).toContain(`LORA ${year}. Some rights reserved.`);
    expect(edited).not.toContain("Zworks");
  });

  it("Join us form", () => {
    const defaults = text(renderToStaticMarkup(<JoinUsPage locale="en" texts={pickTexts(resolveSiteTexts("en", []), JOIN_TEXT_KEYS)} />));
    for (const expected of ["Join Us", "Membership Application Form", "طلب إنتساب", "Name / الاسم", "Recommendations", "Full Member", "عضو مؤازر", "Submit application"]) expect(defaults, expected).toContain(expected);
    const rows = JOIN_TEXT_KEYS.filter((key) => !["join.sending", "join.success", "join.error", "join.errorRateLimit", "join.errorUnavailable", "join.yearPlaceholder"].includes(key)).map((key) => ({ key, value: `X:${key}` }));
    const raw = renderToStaticMarkup(<JoinUsPage locale="ar" texts={pickTexts(resolveSiteTexts("ar", [...rows, { key: "join.yearPlaceholder", value: "1990" }]), JOIN_TEXT_KEYS)} />);
    for (const row of rows) expect(text(raw), row.key).toContain(row.value);
    expect(raw).toContain('placeholder="1990"');
    expect(text(raw)).not.toContain("Membership Application Form");
  });
});

describe("admin form generated from the schema", () => {
  it("renders a labelled control for every field of every schema, and no JSON", async () => {
    const { FieldForm } = await import("@/components/admin/field-form");
    const { SECTION_SCHEMAS } = await import("@/lib/content-schema");
    for (const [id, schema] of Object.entries(SECTION_SCHEMAS)) {
      const fields = schema.fields as readonly import("@/lib/content-schema").FieldDef[];
      const values = toFormValues(fields, {}, {});
      const raw = renderToStaticMarkup(<FieldForm fields={fields} values={values} defaults={values} resetKeys={new Set()} onChange={() => undefined} onReset={() => undefined} idPrefix="t" />);
      const html = text(raw);
      for (const field of fields) expect(html, `${id}.${field.key}`).toContain(field.label);
      // One control per simple field, addressed by its label.
      for (const field of fields) {
        if (field.kind === "text" || field.kind === "textarea" || field.kind === "image") expect(raw, `${id}.${field.key}`).toContain(`for="t-${field.key.replace(/\W+/g, "-")}"`);
      }
      expect(raw).not.toContain("JSON");
      expect(raw).not.toMatch(/[{}]\s*&quot;/);
    }
  });

  it("shows paragraphs, links and photo lists with add, remove and reorder controls, and the stored values", async () => {
    const { FieldForm } = await import("@/components/admin/field-form");
    const fields = mergedBlockFields(MERGED_WHO_WE_ARE_BLOCKS.find((block) => block.id === "photos")!).concat(mergedBlockFields(MERGED_WHO_WE_ARE_BLOCKS.find((block) => block.id === "identity")!), mergedBlockFields(MERGED_WHO_WE_ARE_BLOCKS.find((block) => block.id === "banner")!));
    const values = toFormValues(fields, { body: ["Paragraph one", "Paragraph two"], images: [{ src: "/lora/gallery/a.jpg", alt: "A", caption: "Cap" }], cta: { label: "Go", href: "#identity" } }, {});
    const defaults = toFormValues(fields, {}, {});
    const raw = renderToStaticMarkup(<FieldForm fields={fields} values={values} defaults={defaults} resetKeys={new Set(["statValue"])} onChange={() => undefined} onReset={() => undefined} idPrefix="t" />);
    for (const expected of ["Paragraph one", "Paragraph two", "Add paragraph", "Add photo", "Photo 1", 'value="/lora/gallery/a.jpg"', 'value="Cap"', 'value="Go"', 'value="#identity"', "Button text", "Move paragraph 2 up", "Remove photo 1", "Reset to default", "Will go back to the default when you save.", '<img src="/lora/gallery/a.jpg"']) {
      expect(raw, expected).toContain(expected);
    }
  });
});
