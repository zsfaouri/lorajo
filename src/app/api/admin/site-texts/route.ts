import { NextRequest } from "next/server";

import { ApiError, withAdmin, parseBody, logAudit } from "@/lib/api-helpers";
import { revalidatePublicContent } from "@/lib/revalidate";
import { SITE_TEXT_GROUPS, SITE_TEXT_REGISTRY, cleanSiteTextValue, isSiteTextKey, siteTextDefault } from "@/lib/site-text";

const MAX_CHANGES = 1000;

/** The whole registry with the stored value (or null) for each language. */
export async function GET() {
  return withAdmin(async ({ prisma }) => {
    const rows = await prisma.siteText.findMany({ select: { key: true, locale: true, value: true } });
    const stored = new Map(rows.map((row) => [`${row.key}|${row.locale}`, row.value]));
    return {
      groups: SITE_TEXT_GROUPS,
      items: SITE_TEXT_REGISTRY.map((def) => ({
        key: def.key,
        group: def.group,
        label: def.label,
        multiline: Boolean(def.multiline),
        help: def.help ?? null,
        enOnly: Boolean(def.enOnly),
        defaults: { en: def.en, ar: def.ar },
        values: { en: stored.get(`${def.key}|EN`) ?? null, ar: stored.get(`${def.key}|AR`) ?? null },
      })),
    };
  });
}

type Change = { key: string; locale: "en" | "ar"; value: string | null };

/**
 * Body: { changes: [{ key, locale: "en" | "ar", value }] }. `value: null` resets the key to its
 * default (the row is removed). Every key is checked against the registry; one unknown key
 * rejects the whole request and nothing is written.
 */
export async function PUT(req: NextRequest) {
  return withAdmin(async ({ prisma, email }) => {
    const body = await parseBody<{ changes?: unknown }>(req);
    const raw = body && typeof body === "object" ? (body as { changes?: unknown }).changes : undefined;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CHANGES) throw new ApiError(400, "Invalid request");

    const changes: Change[] = raw.map((item) => {
      if (!item || typeof item !== "object") throw new ApiError(400, "Invalid request");
      const { key, locale, value } = item as Record<string, unknown>;
      if (!isSiteTextKey(key)) throw new ApiError(400, `Unknown text key: ${String(key).slice(0, 80)}`);
      if (locale !== "en" && locale !== "ar") throw new ApiError(400, "Invalid language");
      if (value !== null && typeof value !== "string") throw new ApiError(400, "Invalid value");
      const cleaned = value === null ? null : cleanSiteTextValue(value);
      // The two link texts become an href on the public site: web addresses only.
      if (cleaned && key.endsWith("Url") && !/^https?:\/\//i.test(cleaned.trim())) throw new ApiError(400, "A link must start with https://");
      // Saving the default wording is the same as a reset: no row, so the registry stays the source.
      return { key, locale, value: cleaned !== null && cleaned === siteTextDefault(key, locale) ? null : cleaned };
    });

    await prisma.$transaction(
      changes.map((change) => {
        const locale = change.locale === "ar" ? "AR" : "EN";
        if (change.value === null) return prisma.siteText.deleteMany({ where: { key: change.key, locale } });
        return prisma.siteText.upsert({
          where: { key_locale: { key: change.key, locale } },
          create: { key: change.key, locale, value: change.value },
          update: { value: change.value },
        });
      }),
    );
    await logAudit(prisma, { action: "UPDATE", entity: "SiteText", after: { changes }, metadata: { email } });
    revalidatePublicContent();
    return { saved: changes.length };
  });
}
