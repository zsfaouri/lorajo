/**
 * Server side of the admin page editor: what the editor shows for a page, and how a save is
 * validated and written. Every write goes through the content schema (explicit field picking);
 * request bodies are never handed to Prisma as they arrive.
 */
import { Prisma, type PrismaClient } from "@prisma/client";

import { ApiError } from "@/lib/api-helpers";
import {
  ContentValidationError,
  applyPatch,
  isPlainObject,
  sanitizePatch,
  sanitizeRawJson,
  type ContentPatch,
  type Json,
} from "@/lib/content-form";
import {
  MERGED_INTO_WHO_WE_ARE,
  MERGED_PAGE_SLUG,
  MERGED_SOURCES,
  MERGED_WHO_WE_ARE_BLOCKS,
  SECTION_SCHEMAS,
  mergedBlockFields,
  publicPathFor,
  schemaIdFor,
  type FieldDef,
  type MergedSourceId,
  type SchemaId,
} from "@/lib/content-schema";
import { fallbackPages } from "@/lib/fallback-data";
import type { CmsSection, LocaleCode } from "@/types/cms";

type Db = PrismaClient | Prisma.TransactionClient;
type DbLocale = "EN" | "AR";

export type EditorBlock = {
  /** Merged page: the block id. Other pages: the section id. */
  blockId: string;
  label: string;
  appearsAs: string;
  /** Null when the site has no form for this section type (Advanced JSON only). */
  schemaId: SchemaId | null;
  /** Merged page: the fields of the schema shown in this block. Null means all fields. */
  fieldKeys: string[] | null;
  /** Null when the section does not exist yet: it is created on the first save. */
  sectionId: string | null;
  /** The page that owns the stored section (differs from the edited page for "What we do"). */
  storedOnPageId: string | null;
  type: string;
  variant: string;
  isVisible: boolean;
  sortOrder: number;
  content: Json;
  settings: Json;
  spacing: Json | null;
  background: Json | null;
  alignment: string | null;
  /** Where the block is stored when that is another page ("What we do"). */
  storedIn: string | null;
  related: { label: string; href: string } | null;
};

export type EditorNotice = { tone: "info" | "warning"; text: string; link?: { label: string; href: string } };

export type EditorData = {
  page: { id: string; locale: LocaleCode; slug: string; title: string; seoTitle: string | null; seoDescription: string | null; seoImage: string | null; status: string };
  mode: "merged" | "sections";
  publicPath: string;
  notices: EditorNotice[];
  blocks: EditorBlock[];
};

function asJson(value: unknown): Json {
  return isPlainObject(value) ? value : {};
}
function asJsonOrNull(value: unknown): Json | null {
  return isPlainObject(value) ? value : null;
}
function localeCode(locale: DbLocale): LocaleCode {
  return locale === "AR" ? "ar" : "en";
}
function input(value: Json): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/** Converts validation problems into a 400 with a message that is safe to show. */
function validated<T>(run: () => T): T {
  try {
    return run();
  } catch (caught) {
    if (caught instanceof ContentValidationError) throw new ApiError(400, caught.message);
    throw caught;
  }
}

type StoredSection = { id: string; type: string; variant: string; sortOrder: number; isVisible: boolean; content: unknown; settings: unknown; spacing: unknown; background: unknown; alignment: string | null };

async function loadPage(db: Db, locale: DbLocale, slug: string) {
  return db.page.findUnique({
    where: { locale_slug: { locale, slug } },
    include: { sections: { orderBy: { sortOrder: "asc" } } },
  });
}

/**
 * The stored section behind one part of the merged page, found the same way the public page finds
 * it: the first VISIBLE section of the wanted type, on a PUBLISHED page. When the page is missing
 * the public site shows the built-in fallback page, so the editor shows that content too.
 */
async function resolveMergedSource(db: Db, locale: DbLocale, sourceId: MergedSourceId) {
  const source = MERGED_SOURCES[sourceId];
  const page = await loadPage(db, locale, source.slug);
  if (page) {
    let section: StoredSection | null = null;
    for (const type of source.types) {
      section = page.sections.find((item) => item.type === type && item.isVisible) ?? null;
      if (section) break;
    }
    return { source, page, section, fallback: null as CmsSection | null };
  }
  const fallbackPage = fallbackPages[localeCode(locale)]?.[source.slug] ?? null;
  let fallback: CmsSection | null = null;
  for (const type of source.types) {
    fallback = fallbackPage?.sections.find((item) => item.type === type) ?? null;
    if (fallback) break;
  }
  return { source, page: null, section: null as StoredSection | null, fallback };
}

function sectionLabel(type: string, variant: string) {
  const schemaId = schemaIdFor(type, variant);
  if (schemaId) return { schemaId, label: SECTION_SCHEMAS[schemaId].label, appearsAs: SECTION_SCHEMAS[schemaId].appearsAs };
  return { schemaId: null, label: type.replace(/_/g, " "), appearsAs: "This block type has no form yet. It can be edited as JSON under Advanced." };
}

export async function loadEditor(prisma: PrismaClient, pageId: string): Promise<EditorData> {
  const page = await prisma.page.findUnique({ where: { id: pageId }, include: { sections: { orderBy: { sortOrder: "asc" } } } });
  if (!page) throw new ApiError(404, "Page not found");
  const locale = localeCode(page.locale);
  const publicPath = publicPathFor(locale, page.slug);
  const notices: EditorNotice[] = [];

  if (page.status !== "PUBLISHED") {
    notices.push({ tone: "warning", text: "This page is not published, so the site does not show what is saved here. Set Status to PUBLISHED and press Save page for your texts to appear." });
  }

  const data: EditorData = {
    page: { id: page.id, locale, slug: page.slug, title: page.title, seoTitle: page.seoTitle, seoDescription: page.seoDescription, seoImage: page.seoImage, status: page.status },
    mode: page.slug === MERGED_PAGE_SLUG ? "merged" : "sections",
    publicPath: publicPath.path,
    notices,
    blocks: [],
  };

  if (data.mode === "merged") {
    notices.push({ tone: "info", text: "Every block the Who we are page shows is listed below, from top to bottom. Open a block, change the text and press Save." });
    const resolved = new Map<MergedSourceId, Awaited<ReturnType<typeof resolveMergedSource>>>();
    for (const block of MERGED_WHO_WE_ARE_BLOCKS) {
      if (!resolved.has(block.source)) resolved.set(block.source, await resolveMergedSource(prisma, page.locale, block.source));
      const found = resolved.get(block.source)!;
      const stored = found.section;
      data.blocks.push({
        blockId: block.id,
        label: block.label,
        appearsAs: block.appearsAs,
        schemaId: found.source.schema,
        fieldKeys: [...block.keys],
        sectionId: stored?.id ?? null,
        storedOnPageId: found.page?.id ?? null,
        type: stored?.type ?? found.fallback?.type ?? found.source.createType,
        variant: stored?.variant ?? found.fallback?.variant ?? found.source.createVariant,
        isVisible: true,
        sortOrder: stored?.sortOrder ?? 0,
        content: asJson(stored?.content ?? found.fallback?.content),
        settings: asJson(stored?.settings ?? found.fallback?.settings),
        spacing: null,
        background: null,
        alignment: null,
        storedIn: found.source.slug === page.slug ? null : found.source.slug,
        related: block.related ?? null,
      });
    }
    return data;
  }

  if ((MERGED_INTO_WHO_WE_ARE as readonly string[]).includes(page.slug)) {
    const merged = await prisma.page.findUnique({ where: { locale_slug: { locale: page.locale, slug: MERGED_PAGE_SLUG } }, select: { id: true } });
    notices.push({
      tone: "warning",
      text:
        page.slug === "what-we-do"
          ? "Visitors never see this page on its own: its address opens Who we are, which shows this page's text and photos in its \"What we do\" block. Edit them in the Who we are editor."
          : "Visitors never see this page: its address opens Who we are. Edit the Who we are page instead.",
      link: merged ? { label: "Open the Who we are editor", href: `/admin/pages/${merged.id}` } : undefined,
    });
  }
  if (page.slug === "join-us") {
    notices.push({ tone: "warning", text: "The Join us page is a fixed form and does not use the blocks below. Every text of the form is in Site texts, group \"Join us form\".", link: { label: "Open Site texts", href: `/admin/site-texts?group=${encodeURIComponent("Join us form")}` } });
  }

  data.blocks = page.sections.map((section) => {
    const info = sectionLabel(section.type, section.variant);
    return {
      blockId: section.id,
      label: info.label,
      appearsAs: info.appearsAs,
      schemaId: info.schemaId,
      fieldKeys: null,
      sectionId: section.id,
      storedOnPageId: page.id,
      type: section.type,
      variant: section.variant,
      isVisible: section.isVisible,
      sortOrder: section.sortOrder,
      content: asJson(section.content),
      settings: asJson(section.settings),
      spacing: asJsonOrNull(section.spacing),
      background: asJsonOrNull(section.background),
      alignment: section.alignment,
      storedIn: null,
      related: null,
    };
  });
  return data;
}

/** Creates a page that only existed as built-in fallback content, with all of its fallback sections. */
async function createPageFromFallback(db: Db, locale: DbLocale, slug: string) {
  const fallback = fallbackPages[localeCode(locale)]?.[slug];
  const page = await db.page.create({
    data: {
      locale,
      slug,
      title: fallback?.title ?? slug,
      seoTitle: fallback?.seoTitle ?? null,
      seoDescription: fallback?.seoDescription ?? null,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });
  const sections: StoredSection[] = [];
  for (const section of fallback?.sections ?? []) {
    sections.push(
      await db.pageSection.create({
        data: {
          pageId: page.id,
          type: section.type,
          variant: section.variant,
          sortOrder: section.sortOrder,
          isVisible: section.isVisible,
          content: input(asJson(section.content)),
          settings: input(asJson(section.settings)),
          spacing: section.spacing ? input(asJson(section.spacing)) : undefined,
          background: section.background ? input(asJson(section.background)) : undefined,
        },
      }),
    );
  }
  return { page, sections };
}

/**
 * Saves one block of the merged Who we are page. The section row (and, if the page only existed
 * as fallback content, the page) is created on the first save.
 */
export async function saveMergedBlock(prisma: PrismaClient, pageId: string, body: unknown) {
  if (!isPlainObject(body) || typeof body.blockId !== "string") throw new ApiError(400, "Invalid request");
  const page = await prisma.page.findUnique({ where: { id: pageId }, select: { id: true, slug: true, locale: true } });
  if (!page) throw new ApiError(404, "Page not found");
  if (page.slug !== MERGED_PAGE_SLUG) throw new ApiError(400, "This page is edited block by block");
  const block = MERGED_WHO_WE_ARE_BLOCKS.find((item) => item.id === body.blockId);
  if (!block) throw new ApiError(400, "Unknown block");

  const fields = mergedBlockFields(block);
  const patch = validated(() => sanitizePatch(fields, body.patch));

  return prisma.$transaction(async (tx) => {
    const found = await resolveMergedSource(tx, page.locale, block.source);
    let target = found.section;
    let targetPageId = found.page?.id ?? null;
    let created = false;

    if (!found.page) {
      const made = await createPageFromFallback(tx, page.locale, found.source.slug);
      targetPageId = made.page.id;
      for (const type of found.source.types) {
        target = made.sections.find((item) => item.type === type) ?? null;
        if (target) break;
      }
      created = true;
    }
    if (!target) {
      const last = await tx.pageSection.findFirst({ where: { pageId: targetPageId! }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      target = await tx.pageSection.create({
        data: { pageId: targetPageId!, type: found.source.createType, variant: found.source.createVariant, sortOrder: (last?.sortOrder ?? -1) + 1, isVisible: true, content: {}, settings: {} },
      });
      created = true;
    }

    const before = { content: target.content, settings: target.settings };
    const content = applyPatch(target.content, patch.content);
    const settings = applyPatch(target.settings, patch.settings);
    const section = await tx.pageSection.update({ where: { id: target.id }, data: { content: input(content), settings: input(settings) } });
    return { section, before, created, storedOnPageId: targetPageId! };
  });
}

function parseLooseJson(value: unknown): unknown {
  // The old editor sent spacing and background as JSON text.
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '""' || trimmed === "null") return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function fieldsForSection(type: string, variant: string): readonly FieldDef[] | null {
  const schemaId = schemaIdFor(type, variant);
  return schemaId ? SECTION_SCHEMAS[schemaId].fields : null;
}

/** Explicit field picking for PUT /api/admin/pages/[id]/sections/[sectionId]. */
export async function saveSection(prisma: PrismaClient, pageId: string, sectionId: string, body: unknown) {
  if (!isPlainObject(body)) throw new ApiError(400, "Invalid request");
  const existing = await prisma.pageSection.findFirst({ where: { id: sectionId, pageId } });
  if (!existing) throw new ApiError(404, "Section not found");

  const data: Prisma.PageSectionUpdateInput = {};
  if (typeof body.variant === "string" && body.variant.trim()) data.variant = body.variant.trim().slice(0, 80);
  if (typeof body.isVisible === "boolean") data.isVisible = body.isVisible;
  if (typeof body.alignment === "string") data.alignment = body.alignment.slice(0, 20);
  else if (body.alignment === null) data.alignment = null;
  for (const key of ["spacing", "background"] as const) {
    if (!(key in body)) continue;
    const parsed = parseLooseJson(body[key]);
    if (parsed === null) data[key] = Prisma.DbNull;
    else if (isPlainObject(parsed)) data[key] = input(validated(() => sanitizeRawJson(parsed, key)));
  }

  let content = asJson(existing.content);
  let settings = asJson(existing.settings);
  // Advanced (JSON) mode replaces the whole object. `content` / `settings` are the old editor's names.
  const rawContent = body.rawContent ?? body.content;
  const rawSettings = body.rawSettings ?? body.settings;
  if (rawContent !== undefined) content = validated(() => sanitizeRawJson(rawContent, "Content"));
  if (rawSettings !== undefined) settings = validated(() => sanitizeRawJson(rawSettings, "Settings"));

  if (body.patch !== undefined) {
    const variant = typeof data.variant === "string" ? data.variant : existing.variant;
    const fields = fieldsForSection(existing.type, variant);
    if (!fields) throw new ApiError(400, "This block type has no form. Use Advanced (JSON).");
    const patch: ContentPatch = validated(() => sanitizePatch(fields, body.patch));
    content = applyPatch(content, patch.content);
    settings = applyPatch(settings, patch.settings);
  }
  if (rawContent !== undefined || body.patch !== undefined) data.content = input(content);
  if (rawSettings !== undefined || body.patch !== undefined) data.settings = input(settings);

  const section = await prisma.pageSection.update({ where: { id: sectionId }, data });
  return { section, before: existing };
}

const PAGE_STATUSES = new Set(["DRAFT", "PUBLISHED", "ARCHIVED"]);

/** Explicit field picking for PUT /api/admin/pages/[id]. */
export function pickPageUpdate(body: unknown): Prisma.PageUpdateInput {
  if (!isPlainObject(body)) throw new ApiError(400, "Invalid request");
  const data: Prisma.PageUpdateInput = {};
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : null);
  if ("title" in body) {
    const title = text(body.title, 200);
    if (!title) throw new ApiError(400, "Title is required");
    data.title = title;
  }
  if ("slug" in body) {
    const slug = text(body.slug, 120);
    if (!slug || !/^[A-Za-z0-9][A-Za-z0-9_/-]*$/.test(slug)) throw new ApiError(400, "The slug may only contain letters, numbers and dashes");
    data.slug = slug;
  }
  if ("seoTitle" in body) data.seoTitle = text(body.seoTitle, 300) || null;
  if ("seoDescription" in body) data.seoDescription = text(body.seoDescription, 1000) || null;
  if ("seoImage" in body) {
    const image = text(body.seoImage, 1000) || null;
    if (image && !/^(\/(?!\/)|https?:\/\/)/i.test(image)) throw new ApiError(400, "The SEO image must start with / or https://");
    data.seoImage = image;
  }
  if ("status" in body) {
    if (typeof body.status !== "string" || !PAGE_STATUSES.has(body.status)) throw new ApiError(400, "Invalid status");
    data.status = body.status as "DRAFT" | "PUBLISHED" | "ARCHIVED";
  }
  return data;
}

/** Explicit field picking for POST /api/admin/pages/[id]/sections. */
export function pickNewSection(body: unknown) {
  if (!isPlainObject(body)) throw new ApiError(400, "Invalid request");
  const type = typeof body.type === "string" ? body.type.trim() : "";
  if (!/^[a-z][a-z0-9_]{0,60}$/.test(type)) throw new ApiError(400, "Invalid section type");
  const variant = typeof body.variant === "string" && body.variant.trim() ? body.variant.trim().slice(0, 80) : "default";
  return {
    type,
    variant,
    content: validated(() => sanitizeRawJson(body.content ?? {}, "Content")),
    settings: validated(() => sanitizeRawJson(body.settings ?? {}, "Settings")),
    sortOrder: typeof body.sortOrder === "number" && Number.isInteger(body.sortOrder) && body.sortOrder >= 0 ? body.sortOrder : undefined,
    isVisible: typeof body.isVisible === "boolean" ? body.isVisible : true,
    alignment: typeof body.alignment === "string" ? body.alignment.slice(0, 20) : undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// Footer columns (Admin > Footer)
// ---------------------------------------------------------------------------------------------

function pickFooterLinks(value: unknown): Array<{ label: string; href: string }> {
  if (!Array.isArray(value) || value.length > 50) throw new ApiError(400, "Links must be a list");
  const linkField: FieldDef = { key: "link", label: "Link", kind: "link", default: { label: "", href: "" } };
  return value.map((item) => validated(() => sanitizePatch([linkField], { content: { link: item } }).content.link as { label: string; href: string }));
}

/**
 * Explicit field picking for a footer column. `existingContent` is the stored content when
 * updating (form fields are merged into it, unknown keys are preserved) and null when creating.
 */
export function pickFooterColumn(body: unknown, existingContent: unknown | null) {
  if (!isPlainObject(body)) throw new ApiError(400, "Invalid request");
  const out: { title?: string; content?: Prisma.InputJsonValue; links?: Prisma.InputJsonValue; sortOrder?: number } = {};
  if ("title" in body) {
    if (typeof body.title !== "string" || !body.title.trim()) throw new ApiError(400, "Title is required");
    out.title = body.title.trim().slice(0, 200);
  }
  if (typeof body.sortOrder === "number" && Number.isInteger(body.sortOrder) && body.sortOrder >= 0) out.sortOrder = body.sortOrder;

  let content = asJson(existingContent);
  let touched = existingContent === null;
  const raw = body.rawContent ?? body.content;
  if (raw !== undefined) {
    content = validated(() => sanitizeRawJson(raw, "Content"));
    touched = true;
  }
  if (body.patch !== undefined) {
    const patch = validated(() => sanitizePatch(SECTION_SCHEMAS.footer.fields, body.patch));
    content = applyPatch(content, patch.content);
    touched = true;
  }
  if (touched) out.content = input(content);
  if ("links" in body) out.links = pickFooterLinks(body.links) as unknown as Prisma.InputJsonValue;
  else if (existingContent === null) out.links = [];
  return out;
}
