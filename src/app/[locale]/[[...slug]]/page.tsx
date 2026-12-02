import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DynamicPage } from "@/components/cms/dynamic-page";
import { JoinUsPage } from "@/components/cms/join-us-page";
import { MergedWhoWeArePage } from "@/components/cms/merged-who-we-are-page";
import { getMembers, getPageBySlug } from "@/lib/cms-data";
import { normalizeLocale, normalizeSlug } from "@/lib/cms-constants";
import { absoluteUrl, defaultOgImage, pageAlternates, pagePath, seoImage, webPageJsonLd } from "@/lib/seo";
import { pickTexts } from "@/lib/site-text";
import { FOUNDER_TEXT_KEYS, JOIN_TEXT_KEYS } from "@/lib/site-text-keys";
import { getSiteTexts } from "@/lib/site-text-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug?: string[] }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug: rawSlug } = await params;
  const locale = normalizeLocale(rawLocale);
  const slug = normalizeSlug(rawSlug);
  const texts = await getSiteTexts(locale);
  const siteName = texts["seo.siteName"];
  if (slug === "join-us") {
    const title = texts["join.seoTitle"];
    const description = texts["join.seoDescription"];
    const image = absoluteUrl(defaultOgImage);
    return {
      title,
      description,
      alternates: pageAlternates(locale, slug),
      openGraph: {
        title,
        description,
        url: pagePath(locale, slug),
        siteName,
        images: [{ url: image, width: 1200, height: 630, alt: texts["join.ogAlt"] }],
        locale: locale === "ar" ? "ar_JO" : "en_US",
        alternateLocale: [locale === "ar" ? "en_US" : "ar_JO"],
        type: "website",
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [image],
      },
    };
  }

  const page = await getPageBySlug(locale, slug);
  const title = page?.seoTitle ?? page?.title ?? siteName;
  const description = page?.seoDescription ?? texts["seo.defaultDescription"];
  const image = page ? seoImage(page) : defaultOgImage;

  return {
    title,
    description,
    alternates: pageAlternates(locale, slug),
    openGraph: {
      title,
      description,
      url: pagePath(locale, slug),
      siteName,
      images: [
        {
          url: absoluteUrl(image),
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      locale: locale === "ar" ? "ar_JO" : "en_US",
      alternateLocale: [locale === "ar" ? "en_US" : "ar_JO"],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [absoluteUrl(image)],
    },
  };
}

export default async function CmsRoute({
  params,
}: {
  params: Promise<{ locale: string; slug?: string[] }>;
}) {
  const { locale: rawLocale, slug: rawSlug } = await params;
  const locale = normalizeLocale(rawLocale);
  const slug = normalizeSlug(rawSlug);
  if (slug === "home") redirect(`/${locale}/who-we-are`);
  if (slug === "what-we-do" || slug === "founding-members") redirect(`/${locale}/who-we-are`);

  if (slug === "join-us") {
    const texts = await getSiteTexts(locale);
    return <JoinUsPage locale={locale} texts={pickTexts(texts, JOIN_TEXT_KEYS)} />;
  }

  const page = await getPageBySlug(locale, slug);

  if (!page) notFound();

  if (slug === "who-we-are") {
    const [whatPage, members, texts] = await Promise.all([getPageBySlug(locale, "what-we-do"), getMembers(locale), getSiteTexts(locale)]);
    return (
      <>
        <MergedWhoWeArePage locale={locale} whoPage={page} whatPage={whatPage} members={members} founderTexts={pickTexts(texts, FOUNDER_TEXT_KEYS)} />
        <script type="application/ld+json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: JSON.stringify(webPageJsonLd(page)) }} />
      </>
    );
  }

  return (
    <>
      <DynamicPage page={page} />
      <script type="application/ld+json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: JSON.stringify(webPageJsonLd(page)) }} />
    </>
  );
}
