/* eslint-disable @typescript-eslint/no-explicit-any -- the in-memory database stand-in mirrors loosely typed Prisma calls */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SITE_TEXT_MAX_LENGTH, SITE_TEXT_REGISTRY } from "@/lib/site-text";

const h = vi.hoisted(() => ({
  session: null as { email: string; version: string } | null,
  prisma: {} as Record<string, any>,
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => h.session }));
vi.mock("@/lib/session", () => ({ tokenVersionFor: async () => "v1" }));
vi.mock("@/lib/prisma", () => ({ requirePrisma: () => h.prisma, getPrisma: () => h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath, unstable_noStore: () => undefined }));

const SESSION = { email: "admin@example.org", version: "v1" };
const request = (method: string, body?: unknown) =>
  new NextRequest("http://x/api/admin/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

type Section = { id: string; pageId: string; type: string; variant: string; sortOrder: number; isVisible: boolean; content: any; settings: any; spacing: any; background: any; alignment: string | null };
type Page = { id: string; locale: "EN" | "AR"; slug: string; title: string; seoTitle: string | null; seoDescription: string | null; seoImage: string | null; status: string };

/** A small in-memory stand-in for the three Prisma models these routes touch. */
function fakeDb(pages: Page[], sections: Section[], siteTexts: Array<{ key: string; locale: string; value: string }> = []) {
  let nextId = 1;
  const withSections = (page: Page | undefined) => (page ? { ...page, sections: sections.filter((s) => s.pageId === page.id).sort((a, b) => a.sortOrder - b.sortOrder) } : null);
  const db: Record<string, any> = {
    adminUser: { findUnique: vi.fn().mockResolvedValue({ passwordHash: "x" }) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    page: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return withSections(pages.find((p) => p.id === where.id));
        const { locale, slug } = where.locale_slug;
        return withSections(pages.find((p) => p.locale === locale && p.slug === slug));
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const page = pages.find((p) => p.id === where.id);
        if (!page) throw new Error("not found");
        return page;
      }),
      create: vi.fn(async ({ data }: any) => {
        const page = { id: `page-new-${nextId++}`, seoImage: null, ...data } as Page;
        pages.push(page);
        return page;
      }),
      update: vi.fn(async ({ where, data }: any) => Object.assign(pages.find((p) => p.id === where.id)!, data)),
    },
    pageSection: {
      findFirst: vi.fn(async ({ where, orderBy }: any) => {
        let list = sections.filter((s) => (!where.id || s.id === where.id) && (!where.pageId || s.pageId === where.pageId));
        if (orderBy?.sortOrder === "desc") list = [...list].sort((a, b) => b.sortOrder - a.sortOrder);
        return list[0] ?? null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const section = { id: `sec-new-${nextId++}`, spacing: null, background: null, alignment: null, ...data } as Section;
        sections.push(section);
        return section;
      }),
      update: vi.fn(async ({ where, data }: any) => Object.assign(sections.find((s) => s.id === where.id)!, data)),
    },
    siteText: {
      findMany: vi.fn(async () => siteTexts),
      upsert: vi.fn((args: any) => ({ op: "upsert", args })),
      deleteMany: vi.fn((args: any) => ({ op: "deleteMany", args })),
    },
  };
  db.$transaction = vi.fn(async (arg: any) => (typeof arg === "function" ? arg(db) : arg));
  return db;
}

const WHO: Page = { id: "p-who", locale: "EN", slug: "who-we-are", title: "L.O.R.A", seoTitle: null, seoDescription: null, seoImage: null, status: "PUBLISHED" };
const WHAT: Page = { id: "p-what", locale: "EN", slug: "what-we-do", title: "What we do ?", seoTitle: null, seoDescription: null, seoImage: null, status: "PUBLISHED" };
const GALLERY: Page = { id: "p-gal", locale: "EN", slug: "photo-gallery", title: "PHOTO GALLERY", seoTitle: null, seoDescription: null, seoImage: null, status: "PUBLISHED" };
const section = (over: Partial<Section>): Section => ({ id: "s", pageId: "p-who", type: "hero", variant: "centered_minimal", sortOrder: 0, isVisible: true, content: {}, settings: {}, spacing: null, background: null, alignment: null, ...over });

beforeEach(() => {
  h.session = SESSION;
  h.revalidatePath.mockClear();
  h.prisma = fakeDb([], []);
});

describe("authentication", () => {
  const routes: Array<[string, string[], Record<string, string>]> = [
    ["@/app/api/admin/site-texts/route", ["GET", "PUT"], {}],
    ["@/app/api/admin/pages/[id]/editor/route", ["GET", "PUT"], { id: "p-who" }],
    ["@/app/api/admin/pages/[id]/route", ["GET", "PUT", "DELETE"], { id: "p-who" }],
    ["@/app/api/admin/pages/[id]/sections/route", ["GET", "POST"], { id: "p-who" }],
    ["@/app/api/admin/pages/[id]/sections/[sectionId]/route", ["PUT", "DELETE"], { id: "p-who", sectionId: "s" }],
    ["@/app/api/admin/pages/[id]/sections/reorder/route", ["PUT"], { id: "p-who" }],
    ["@/app/api/admin/footer/route", ["GET", "POST"], {}],
    ["@/app/api/admin/footer/[id]/route", ["PUT", "DELETE"], { id: "f" }],
  ];
  for (const [path, methods, params] of routes) {
    for (const method of methods) {
      it(`${method} ${path} answers 401 without a session and touches nothing`, async () => {
        h.session = null;
        const mod: Record<string, (req: NextRequest, c: unknown) => Promise<Response>> = await import(path);
        const res = await mod[method](request(method, method === "GET" || method === "DELETE" ? undefined : { changes: [], patch: {} }), ctx(params));
        expect(res.status).toBe(401);
        expect(h.prisma.adminUser.findUnique).not.toHaveBeenCalled();
        expect(h.prisma.siteText.upsert).not.toHaveBeenCalled();
        expect(h.prisma.pageSection.update).not.toHaveBeenCalled();
        expect(h.revalidatePath).not.toHaveBeenCalled();
      });
    }
  }

  it("a session issued before a password change is refused", async () => {
    h.session = { email: SESSION.email, version: "old" };
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    const res = await PUT(request("PUT", { changes: [{ key: "header.brand", locale: "en", value: "X" }] }));
    expect(res.status).toBe(401);
    expect(h.prisma.siteText.upsert).not.toHaveBeenCalled();
  });
});

describe("/api/admin/site-texts", () => {
  it("GET lists the whole registry with defaults and stored values", async () => {
    h.prisma = fakeDb([], [], [{ key: "header.brand", locale: "AR", value: "لورا" }]);
    const { GET } = await import("@/app/api/admin/site-texts/route");
    const body = await (await GET()).json();
    expect(body.items).toHaveLength(SITE_TEXT_REGISTRY.length);
    const brand = body.items.find((item: any) => item.key === "header.brand");
    expect(brand).toMatchObject({ group: "Header", defaults: { en: "LORA", ar: "LORA" }, values: { en: null, ar: "لورا" } });
    expect(body.groups).toContain("Join us form");
  });

  it("PUT stores a changed value, per language, and revalidates the site", async () => {
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    const res = await PUT(request("PUT", { changes: [{ key: "header.brand", locale: "ar", value: "لورا" }, { key: "join.submit", locale: "en", value: "Send my application" }] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: 2 });
    expect(h.prisma.siteText.upsert).toHaveBeenCalledTimes(2);
    expect(h.prisma.siteText.upsert).toHaveBeenCalledWith({
      where: { key_locale: { key: "header.brand", locale: "AR" } },
      create: { key: "header.brand", locale: "AR", value: "لورا" },
      update: { value: "لورا" },
    });
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(h.prisma.auditLog.create).toHaveBeenCalledTimes(1);
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("PUT rejects an unknown key and writes nothing at all", async () => {
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    const res = await PUT(request("PUT", { changes: [{ key: "header.brand", locale: "en", value: "ok" }, { key: "header.nope", locale: "en", value: "x" }] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Unknown text key/);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.prisma.siteText.upsert).not.toHaveBeenCalled();
    expect(h.revalidatePath).not.toHaveBeenCalled();
  });

  it("PUT rejects bad languages, bad values and bad shapes", async () => {
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    for (const body of [
      {},
      { changes: [] },
      { changes: "x" },
      { changes: [null] },
      { changes: [{ key: "header.brand", locale: "fr", value: "x" }] },
      { changes: [{ key: "header.brand", locale: "en", value: 5 }] },
      { changes: [{ key: "header.brand", locale: "en" }] },
      { changes: [{ key: "__proto__", locale: "en", value: "x" }] },
      { changes: [{ key: "toString", locale: "en", value: "x" }] },
    ]) {
      const res = await PUT(request("PUT", body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(h.prisma.siteText.upsert).not.toHaveBeenCalled();
    expect(h.prisma.siteText.deleteMany).not.toHaveBeenCalled();
  });

  it("PUT only accepts web addresses for the two link texts", async () => {
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    for (const value of ["javascript:alert(1)", "//evil.example", "data:text/html,x"]) {
      expect((await PUT(request("PUT", { changes: [{ key: "footer.instagramUrl", locale: "en", value }] }))).status, value).toBe(400);
    }
    expect(h.prisma.siteText.upsert).not.toHaveBeenCalled();
    expect((await PUT(request("PUT", { changes: [{ key: "footer.facebookUrl", locale: "en", value: "https://www.facebook.com/lora" }] }))).status).toBe(200);
    expect(h.prisma.siteText.upsert).toHaveBeenCalledTimes(1);
  });

  it("PUT resets with null, and saving the default wording is also a reset", async () => {
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    const res = await PUT(request("PUT", { changes: [{ key: "header.brand", locale: "en", value: null }, { key: "join.submit", locale: "ar", value: "Submit application" }] }));
    expect(res.status).toBe(200);
    expect(h.prisma.siteText.upsert).not.toHaveBeenCalled();
    expect(h.prisma.siteText.deleteMany).toHaveBeenCalledWith({ where: { key: "header.brand", locale: "EN" } });
    expect(h.prisma.siteText.deleteMany).toHaveBeenCalledWith({ where: { key: "join.submit", locale: "AR" } });
  });

  it("PUT clamps the length, strips control characters and allows an empty value", async () => {
    const { PUT } = await import("@/app/api/admin/site-texts/route");
    await PUT(request("PUT", { changes: [{ key: "footer.credit", locale: "en", value: `a\u0000${"b".repeat(9000)}` }, { key: "join.eyebrow", locale: "en", value: "" }] }));
    const stored = h.prisma.siteText.upsert.mock.calls.map((call: any[]) => call[0].create);
    expect(stored[0].value).toHaveLength(SITE_TEXT_MAX_LENGTH);
    expect(stored[0].value.startsWith("ab")).toBe(true);
    expect(stored[1]).toEqual({ key: "join.eyebrow", locale: "EN", value: "" });
  });
});

describe("page editor: merged Who we are page", () => {
  it("GET lists every block of the public page in order, with stored content or built-in content", async () => {
    h.prisma = fakeDb([{ ...WHO }], [section({ id: "s-hero", content: { title: "L.O.R.A", subtitle: "sub" } })]);
    const { GET } = await import("@/app/api/admin/pages/[id]/editor/route");
    const body = await (await GET(request("GET"), ctx({ id: "p-who" }))).json();
    expect(body.mode).toBe("merged");
    expect(body.publicPath).toBe("/en/who-we-are");
    expect(body.blocks.map((block: any) => block.blockId)).toEqual(["banner", "statement", "identity", "work", "members", "closing", "photos"]);
    const byId = Object.fromEntries(body.blocks.map((block: any) => [block.blockId, block]));
    expect(byId.banner).toMatchObject({ sectionId: "s-hero", schemaId: "merged.whoHero", content: { subtitle: "sub" } });
    // No text section in the database: the block is still listed (with nothing stored) and has no row yet.
    expect(byId.identity).toMatchObject({ sectionId: null, schemaId: "merged.whoBody", content: {} });
    expect(byId.identity.fieldKeys).toContain("identityEyebrow");
    // The What we do page is not in the database: the site shows the built-in page, so the editor does too.
    expect(byId.work.sectionId).toBeNull();
    expect(byId.work.storedIn).toBe("what-we-do");
    expect(byId.work.content.body.length).toBeGreaterThan(3);
  });

  it("PUT creates the missing section on first save, with only the edited field", async () => {
    const sections = [section({ id: "s-hero", content: { title: "L.O.R.A" } })];
    h.prisma = fakeDb([{ ...WHO }], sections);
    const { PUT } = await import("@/app/api/admin/pages/[id]/editor/route");
    const res = await PUT(request("PUT", { blockId: "identity", patch: { content: { identityEyebrow: "01 / Who we are" } } }), ctx({ id: "p-who" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ saved: true, created: true });
    const created = sections.find((s) => s.type === "rich_text")!;
    expect(created).toMatchObject({ pageId: "p-who", variant: "editorial_body", isVisible: true, sortOrder: 1, content: { identityEyebrow: "01 / Who we are" } });
    expect(sections.find((s) => s.id === "s-hero")!.content).toEqual({ title: "L.O.R.A" });
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(h.prisma.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("PUT merges into the existing section and keeps keys it does not know", async () => {
    const sections = [section({ id: "s-hero", content: { title: "L.O.R.A", legacy: { a: 1 }, ctaTitle: "Old" } })];
    h.prisma = fakeDb([{ ...WHO }], sections);
    const { PUT } = await import("@/app/api/admin/pages/[id]/editor/route");
    const res = await PUT(request("PUT", { blockId: "closing", patch: { content: { ctaTitle: "See the archive", ctaEyebrow: null } } }), ctx({ id: "p-who" }));
    expect(res.status).toBe(200);
    expect(sections[0].content).toEqual({ title: "L.O.R.A", legacy: { a: 1 }, ctaTitle: "See the archive" });
  });

  it("PUT for the What we do block creates that page from the built-in content when it is missing, so nothing else disappears", async () => {
    const pages = [{ ...WHO }];
    const sections: Section[] = [];
    h.prisma = fakeDb(pages, sections);
    const { PUT } = await import("@/app/api/admin/pages/[id]/editor/route");
    const res = await PUT(request("PUT", { blockId: "work", patch: { content: { workEyebrow: "02 / Our work" } } }), ctx({ id: "p-who" }));
    expect(res.status).toBe(200);
    const what = pages.find((p) => p.slug === "what-we-do")!;
    expect(what).toMatchObject({ locale: "EN", status: "PUBLISHED" });
    const body = sections.find((s) => s.pageId === what.id && s.type === "rich_text")!;
    expect(body.content.workEyebrow).toBe("02 / Our work");
    expect(body.content.body.length).toBeGreaterThan(3);
    expect(body.content.images.length).toBeGreaterThan(2);
  });

  it("PUT rejects a field of another block, an unknown block and a non-merged page", async () => {
    h.prisma = fakeDb([{ ...WHO }, { ...GALLERY }], [section({ id: "s-hero" })]);
    const { PUT } = await import("@/app/api/admin/pages/[id]/editor/route");
    const wrongField = await PUT(request("PUT", { blockId: "banner", patch: { content: { ctaTitle: "x" } } }), ctx({ id: "p-who" }));
    expect(wrongField.status).toBe(400);
    expect((await wrongField.json()).error).toMatch(/Unknown field/);
    expect((await PUT(request("PUT", { blockId: "nope", patch: {} }), ctx({ id: "p-who" }))).status).toBe(400);
    expect((await PUT(request("PUT", { blockId: "banner", patch: {} }), ctx({ id: "p-gal" }))).status).toBe(400);
    expect((await PUT(request("PUT", { blockId: "banner", patch: {} }), ctx({ id: "missing" }))).status).toBe(404);
    expect(h.prisma.pageSection.update).not.toHaveBeenCalled();
    expect(h.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("page editor: ordinary pages", () => {
  const galleryDb = () => {
    const sections = [section({ id: "s-gal", pageId: "p-gal", type: "gallery_masonry", variant: "staggered_grid", content: { title: "PHOTO GALLERY", collections: ["A", "B"] }, settings: { keep: true } })];
    h.prisma = fakeDb([{ ...GALLERY }, { ...WHAT }], sections);
    return sections;
  };

  it("GET lists the sections with their form schema, and notes pages that are not shown on their own", async () => {
    galleryDb();
    const { GET } = await import("@/app/api/admin/pages/[id]/editor/route");
    const gallery = await (await GET(request("GET"), ctx({ id: "p-gal" }))).json();
    expect(gallery.mode).toBe("sections");
    expect(gallery.blocks[0]).toMatchObject({ sectionId: "s-gal", schemaId: "gallery_masonry", label: "Photo gallery" });
    const what = await (await GET(request("GET"), ctx({ id: "p-what" }))).json();
    expect(what.publicPath).toBe("/en/who-we-are");
    expect(what.notices.some((notice: any) => /opens Who we are/.test(notice.text))).toBe(true);
  });

  it("PUT section with a patch merges validated fields; nothing else from the body reaches the database", async () => {
    const sections = galleryDb();
    const { PUT } = await import("@/app/api/admin/pages/[id]/sections/[sectionId]/route");
    const res = await PUT(
      request("PUT", { patch: { content: { title: "Our photos" } }, isVisible: false, pageId: "p-evil", id: "s-evil", type: "hero", sortOrder: 99, createdAt: "x", animationPresetId: "y" }),
      ctx({ id: "p-gal", sectionId: "s-gal" }),
    );
    expect(res.status).toBe(200);
    const data = h.prisma.pageSection.update.mock.calls[0][0].data;
    expect(Object.keys(data).sort()).toEqual(["content", "isVisible", "settings"]);
    expect(sections[0]).toMatchObject({ pageId: "p-gal", type: "gallery_masonry", sortOrder: 0, isVisible: false, content: { title: "Our photos", collections: ["A", "B"] }, settings: { keep: true } });
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("PUT section rejects unknown fields and a section of another page", async () => {
    galleryDb();
    const { PUT } = await import("@/app/api/admin/pages/[id]/sections/[sectionId]/route");
    const unknown = await PUT(request("PUT", { patch: { content: { nope: "x" } } }), ctx({ id: "p-gal", sectionId: "s-gal" }));
    expect(unknown.status).toBe(400);
    const otherPage = await PUT(request("PUT", { patch: { content: { title: "x" } } }), ctx({ id: "p-what", sectionId: "s-gal" }));
    expect(otherPage.status).toBe(404);
    expect(h.prisma.pageSection.update).not.toHaveBeenCalled();
    expect(h.revalidatePath).not.toHaveBeenCalled();
  });

  it("PUT section in Advanced (JSON) mode replaces the object after cleaning it", async () => {
    const sections = galleryDb();
    const { PUT } = await import("@/app/api/admin/pages/[id]/sections/[sectionId]/route");
    const res = await PUT(request("PUT", { rawContent: JSON.parse('{"title":"Raw","__proto__":{"x":1}}'), rawSettings: {}, variant: "staggered_grid", spacing: '{"top":"small"}', background: "" }), ctx({ id: "p-gal", sectionId: "s-gal" }));
    expect(res.status).toBe(200);
    expect(sections[0].content).toEqual({ title: "Raw" });
    expect(sections[0].settings).toEqual({});
    expect(sections[0].spacing).toEqual({ top: "small" });
    expect((await PUT(request("PUT", { rawContent: [1, 2] }), ctx({ id: "p-gal", sectionId: "s-gal" }))).status).toBe(400);
  });

  it("PUT page only changes the allowed fields", async () => {
    const pages = [{ ...GALLERY }];
    h.prisma = fakeDb(pages, []);
    const { PUT } = await import("@/app/api/admin/pages/[id]/route");
    const res = await PUT(request("PUT", { title: "Photos", slug: "photo-gallery", seoTitle: "", seoDescription: "d", seoImage: null, status: "PUBLISHED", id: "evil", locale: "AR", sections: { deleteMany: {} }, driveFolderId: "x" }), ctx({ id: "p-gal" }));
    expect(res.status).toBe(200);
    expect(h.prisma.page.update.mock.calls[0][0].data).toEqual({ title: "Photos", slug: "photo-gallery", seoTitle: null, seoDescription: "d", seoImage: null, status: "PUBLISHED" });
    expect(pages[0].locale).toBe("EN");
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
    for (const bad of [{ title: "" }, { status: "LIVE" }, { slug: "a b" }, { seoImage: "javascript:alert(1)" }]) {
      expect((await PUT(request("PUT", bad), ctx({ id: "p-gal" }))).status, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe("footer column save", () => {
  it("merges form fields into the stored content, validates links and never passes the raw body on", async () => {
    const column = { id: "f1", locale: "EN", title: "LORA", sortOrder: 0, content: { text: "Old", custom: "kept", socialLinks: { instagram: "https://instagram.com/a" } }, links: [] as unknown[] };
    h.prisma = fakeDb([], []);
    h.prisma.footerColumn = {
      findUniqueOrThrow: vi.fn(async () => ({ ...column })),
      update: vi.fn(async ({ data }: any) => Object.assign(column, data)),
    };
    const { PUT } = await import("@/app/api/admin/footer/[id]/route");
    const res = await PUT(
      request("PUT", { title: "LORA Amman", patch: { content: { credit: "Built with care", "socialLinks.x": "https://x.com/lora" } }, links: [{ label: "Gallery", href: "/en/photo-gallery", junk: 1 }], locale: "AR", id: "evil" }),
      ctx({ id: "f1" }),
    );
    expect(res.status).toBe(200);
    expect(h.prisma.footerColumn.update.mock.calls[0][0].data).toEqual({
      title: "LORA Amman",
      content: { text: "Old", custom: "kept", credit: "Built with care", socialLinks: { instagram: "https://instagram.com/a", x: "https://x.com/lora" } },
      links: [{ label: "Gallery", href: "/en/photo-gallery" }],
    });
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
    const bad = await PUT(request("PUT", { links: [{ label: "x", href: "javascript:alert(1)" }] }), ctx({ id: "f1" }));
    expect(bad.status).toBe(400);
  });
});
