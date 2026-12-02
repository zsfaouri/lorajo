import { unstable_noStore as noStore } from "next/cache";
import { cache } from "react";

import { getPrisma } from "@/lib/prisma";
import { defaultSiteTexts, makeT, resolveSiteTexts, type SiteTexts } from "@/lib/site-text";
import type { LocaleCode } from "@/types/cms";

/**
 * Site texts for one language: registry defaults overlaid with the rows of the "SiteText" table.
 * Memoised per request (layout, page and metadata share one query). Any failure (database
 * unreachable, table not created yet) returns the defaults, so the public site never breaks on it.
 */
export const getSiteTexts = cache(async (locale: LocaleCode): Promise<SiteTexts> => {
  noStore();
  const prisma = getPrisma();
  if (!prisma) return defaultSiteTexts(locale);
  try {
    const rows = await prisma.siteText.findMany({
      where: { locale: locale === "ar" ? "AR" : "EN" },
      select: { key: true, value: true },
    });
    return resolveSiteTexts(locale, rows);
  } catch {
    return defaultSiteTexts(locale);
  }
});

/** `const t = await getT(locale); t("join.title")` */
export async function getT(locale: LocaleCode) {
  return makeT(await getSiteTexts(locale));
}
