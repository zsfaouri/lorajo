import { notFound } from "next/navigation";

import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { SmoothScrollProvider } from "@/components/layout/smooth-scroll-provider";
import { getFooter, getNavigation } from "@/lib/cms-data";
import { locales, normalizeLocale } from "@/lib/cms-constants";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";
import { pickTexts } from "@/lib/site-text";
import { FOOTER_TEXT_KEYS, HEADER_TEXT_KEYS } from "@/lib/site-text-keys";
import { getSiteTexts } from "@/lib/site-text-server";
import { AdminEditLink } from "@/components/layout/admin-edit-link";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  if (!locales.includes(rawLocale as "en" | "ar")) notFound();

  const locale = normalizeLocale(rawLocale);
  const [navigation, footer, texts] = await Promise.all([getNavigation(locale), getFooter(locale), getSiteTexts(locale)]);

  return (
    <SmoothScrollProvider>
      <div dir={locale === "ar" ? "rtl" : "ltr"} className="min-h-screen bg-[var(--color-soft-white)]">
        <PublicHeader locale={locale} navigation={navigation} texts={pickTexts(texts, HEADER_TEXT_KEYS)} />
        <main>{children}</main>
        <PublicFooter columns={footer} navigation={navigation} texts={pickTexts(texts, FOOTER_TEXT_KEYS)} />
        <AdminEditLink />
        <script type="application/ld+json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd()) }} />
        <script type="application/ld+json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd()) }} />
      </div>
    </SmoothScrollProvider>
  );
}
