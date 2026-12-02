import { Locale, MediaType, PublishState } from "@prisma/client";
import { unstable_noStore as noStore } from "next/cache";

import {
  fallbackFooter,
  fallbackGallery,
  fallbackMembers,
  fallbackNavigation,
  fallbackNeighborhoodArchive,
  fallbackPages,
  fallbackTheme,
} from "@/lib/fallback-data";
import { getDriveGalleryCollections, getDriveNeighborhoodArchiveItems } from "@/lib/drive-gallery";
import { getPrisma } from "@/lib/prisma";
import type { SiteTexts } from "@/lib/site-text";
import { getSiteTexts } from "@/lib/site-text-server";
import { isRecord } from "@/lib/utils";
import type {
  CmsPage,
  EventDto,
  ArticleDto,
  FooterColumnDto,
  GalleryCollectionDto,
  LocaleCode,
  MemberDto,
  NeighborhoodArchiveItem,
  NavigationItemDto,
  ThemeTokens,
} from "@/types/cms";

function toPrismaLocale(locale: LocaleCode) {
  return locale === "ar" ? Locale.AR : Locale.EN;
}

function toLocaleCode(locale: Locale): LocaleCode {
  return locale === Locale.AR ? "ar" : "en";
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function normalizeAssociationName(value: string) {
  return value
    .replaceAll("The Association of Old Residents of Jabal Al-Luweibdeh (LORA)", "luweibdeh old residents association")
    .replaceAll("The Association of Old Residents of Jabal Al-Luweibdeh.", "luweibdeh old residents association")
    .replaceAll("The Association of Old Residents of Jabal Al-Luweibdeh", "luweibdeh old residents association")
    .replaceAll("Association of Old Residents of Jabal Al-Luweibdeh", "luweibdeh old residents association");
}

function normalizeContentText<T>(value: T): T {
  if (typeof value === "string") return normalizeAssociationName(value) as T;
  if (Array.isArray(value)) return value.map((item) => normalizeContentText(item)) as T;
  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, normalizeContentText(item)]),
  ) as T;
}

function galleryTitleForSlug(slug: string, title: string) {
  return title;
}

const publicGallerySlugs = ["famous-figures", "historical-photos", "landmarks"];

function isGoogleDriveSource(source: string | null | undefined) {
  return source?.toLowerCase().includes("google drive") ?? false;
}

async function withPublicTimeout<T>(promise: Promise<T>, fallback: T, timeoutMs = 4000): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timeout = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function localizedMemberBio(value: unknown, locale: LocaleCode) {
  if (typeof value === "string" && value.trim()) return value;
  const bio = asRecord(value);
  const localized = bio[locale];
  if (typeof localized === "string" && localized.trim()) return localized;
  const english = bio.en;
  if (typeof english === "string" && english.trim()) return english;
  const arabic = bio.ar;
  if (typeof arabic === "string" && arabic.trim()) return arabic;
  const text = bio.text;
  return typeof text === "string" && text.trim() ? text : null;
}

function mergedPublicNavigation(locale: LocaleCode, items: NavigationItemDto[], texts: SiteTexts) {
  // Labels used when Navigation has no item for a page (Site texts, group "Navigation defaults").
  const expected = [
    { slug: "who-we-are", label: texts["nav.whoWeAre"] },
    { slug: "photo-gallery", label: texts["nav.photoGallery"] },
    { slug: "neighborhood-archive", label: texts["nav.neighborhoodArchive"] },
    { slug: "join-us", label: texts["nav.joinUs"] },
  ];

  return expected
    .map((target, index) => {
    const path = `/${locale}/${target.slug}`;
    const existing = items.find((item) => item.path === path || item.path.endsWith(`/${target.slug}`));
    return {
      id: existing?.id ?? `nav-${locale}-${target.slug}`,
      label: existing?.label ?? target.label,
      path: existing?.path ?? path,
      sortOrder: existing?.sortOrder ?? index + 1,
      isVisible: existing?.isVisible ?? true,
    };
  })
    .filter((item) => item.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function getActiveTheme(): Promise<ThemeTokens> {
  noStore();
  const prisma = getPrisma();
  if (!prisma) return fallbackTheme;

  try {
    const theme = await prisma.siteTheme.findFirst({ where: { isActive: true } });
    return isRecord(theme?.tokens) ? (theme.tokens as ThemeTokens) : fallbackTheme;
  } catch {
    return fallbackTheme;
  }
}

export async function getNavigation(locale: LocaleCode): Promise<NavigationItemDto[]> {
  noStore();
  const prisma = getPrisma();
  const texts = await getSiteTexts(locale);
  if (!prisma) return mergedPublicNavigation(locale, fallbackNavigation[locale], texts);

  try {
    const items = await prisma.navigationItem.findMany({
      where: { locale: toPrismaLocale(locale), isVisible: true },
      orderBy: { sortOrder: "asc" },
    });

    return mergedPublicNavigation(locale, items.map((item) => ({
      id: item.id,
      label: item.label,
      path: item.path,
      sortOrder: item.sortOrder,
      isVisible: item.isVisible,
    })), texts);
  } catch {
    return mergedPublicNavigation(locale, fallbackNavigation[locale], texts);
  }
}

export async function getFooter(locale: LocaleCode): Promise<FooterColumnDto[]> {
  noStore();
  const prisma = getPrisma();
  if (!prisma) return fallbackFooter[locale];

  try {
    const columns = await prisma.footerColumn.findMany({
      where: { locale: toPrismaLocale(locale) },
      orderBy: { sortOrder: "asc" },
    });

    return columns.map((column) => ({
      id: column.id,
      title: column.title,
      sortOrder: column.sortOrder,
      content: normalizeContentText(asRecord(column.content)),
      links: Array.isArray(column.links) ? (column.links as FooterColumnDto["links"]) : [],
    }));
  } catch {
    return fallbackFooter[locale];
  }
}

export async function getMembers(locale: LocaleCode): Promise<MemberDto[]> {
  noStore();
  const prisma = getPrisma();
  if (!prisma) return fallbackMembers;

  try {
    const members = await prisma.member.findMany({
      where: {
        locale: toPrismaLocale(locale),
        isFounder: true,
        status: PublishState.PUBLISHED,
      },
      include: { mediaAsset: true },
      orderBy: { sortOrder: "asc" },
    });

    return members.map((member) => ({
      id: member.id,
      name: member.name,
      slug: member.slug,
      title: member.title,
      bio: localizedMemberBio(member.bio, locale),
      sortOrder: member.sortOrder,
      image: member.mediaAsset
        ? {
            src: member.mediaAsset.url,
            alt: member.mediaAsset.alt ?? member.name,
            caption: member.mediaAsset.caption ?? undefined,
          }
        : null,
    }));
  } catch {
    return fallbackMembers;
  }
}

export async function getEvents(locale: LocaleCode): Promise<EventDto[]> {
  noStore();
  const prisma = getPrisma();
  if (!prisma) return [];

  try {
    const events = await prisma.event.findMany({
      where: { locale: toPrismaLocale(locale), status: PublishState.PUBLISHED },
      include: { mediaAsset: true },
      orderBy: { startsAt: "asc" },
    });

    return events.map((event) => {
      const content = asRecord(event.content);
      const imageUrl = typeof content.imageUrl === "string" ? content.imageUrl : null;
      const imageAlt = typeof content.imageAlt === "string" ? content.imageAlt : event.title;

      return {
        id: event.id,
        title: event.title,
        slug: event.slug,
        summary: event.summary,
        body: typeof content.body === "string" ? content.body : null,
        startsAt: event.startsAt?.toISOString() ?? null,
        endsAt: event.endsAt?.toISOString() ?? null,
        location: event.location,
        actionLabel: typeof content.actionLabel === "string" ? content.actionLabel : null,
        invitationUrl: typeof content.invitationUrl === "string" ? content.invitationUrl : null,
        videoUrl: typeof content.videoUrl === "string" ? content.videoUrl : null,
        image: event.mediaAsset
          ? {
              src: event.mediaAsset.url,
              alt: event.mediaAsset.alt ?? event.title,
              caption: event.mediaAsset.caption ?? undefined,
            }
          : imageUrl
            ? {
                src: imageUrl,
                alt: imageAlt,
              }
            : null,
      };
    });
  } catch {
    return [];
  }
}

export async function getArticles(locale: LocaleCode): Promise<ArticleDto[]> {
  noStore();
  const prisma = getPrisma();
  if (!prisma) return [];

  try {
    const articles = await prisma.article.findMany({
      where: { locale: toPrismaLocale(locale), status: PublishState.PUBLISHED },
      include: { mediaAsset: true },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    });

    return articles.map((article) => {
      const content = asRecord(article.content);
      const imageUrl = typeof content.imageUrl === "string" ? content.imageUrl : null;
      const imageAlt = typeof content.imageAlt === "string" ? content.imageAlt : article.title;
      return {
        id: article.id,
        title: article.title,
        slug: article.slug,
        excerpt: article.excerpt,
        body: typeof content.body === "string" ? content.body : null,
        publishedAt: article.publishedAt?.toISOString() ?? null,
        image: article.mediaAsset
          ? {
              src: article.mediaAsset.url,
              alt: article.mediaAsset.alt ?? article.title,
              caption: article.mediaAsset.caption ?? undefined,
            }
          : imageUrl
            ? { src: imageUrl, alt: imageAlt }
            : null,
      };
    });
  } catch {
    return [];
  }
}

export async function getGalleryCollections(locale: LocaleCode): Promise<GalleryCollectionDto[]> {
  noStore();
  const prisma = getPrisma();

  async function driveFallback() {
    const driveCollections = await withPublicTimeout(getDriveGalleryCollections().catch(() => []), []);
    return driveCollections.length > 0 ? driveCollections : fallbackGallery;
  }

  if (!prisma) return driveFallback();

  try {
    const collections = await prisma.galleryCollection.findMany({
      where: { locale: toPrismaLocale(locale), status: PublishState.PUBLISHED, slug: { in: publicGallerySlugs } },
      include: {
        images: {
          include: { mediaAsset: true },
          orderBy: { sortOrder: "asc" },
        },
      },
      orderBy: { sortOrder: "asc" },
    });

    const databaseCollections = collections.map((collection) => ({
      id: collection.id,
      title: galleryTitleForSlug(collection.slug, collection.title),
      slug: collection.slug,
      description: collection.description,
      sortOrder: collection.sortOrder,
      images: collection.images
        .filter((image) => isGoogleDriveSource(image.mediaAsset.source))
        .map((image) => ({
          src: image.mediaAsset.url,
          alt: image.alt,
          caption: image.caption ?? image.mediaAsset.caption ?? undefined,
        })),
    }));

    if (databaseCollections.length > 0) return databaseCollections;
    return driveFallback();
  } catch {
    return fallbackGallery;
  }
}

export async function getNeighborhoodArchiveItems(locale: LocaleCode): Promise<NeighborhoodArchiveItem[]> {
  noStore();
  const prisma = getPrisma();
  // The archive traverses nested Drive folders, which regularly exceeds the
  // default 4s budget and silently served stale fallback content. Give it
  // room to finish so new Drive uploads actually reach the public page.
  const driveFallback = () => withPublicTimeout(getDriveNeighborhoodArchiveItems().catch(() => []), [], 15000);
  const texts = await getSiteTexts(locale);
  if (!prisma) {
    const driveItems = await driveFallback();
    return driveItems.length > 0 ? driveItems : fallbackNeighborhoodArchive;
  }

  try {
    const collection = await prisma.galleryCollection.findUnique({
      where: { locale_slug: { locale: toPrismaLocale(locale), slug: "neighborhood-archive" } },
      include: {
        images: {
          include: { mediaAsset: true },
          orderBy: { sortOrder: "asc" },
        },
      },
    });

    const databaseItems =
      collection?.images.filter((item) => isGoogleDriveSource(item.mediaAsset.source)).map((item) => {
        const metadata = asRecord(item.mediaAsset.metadata);
        const thumbnail = typeof metadata.thumbnailUrl === "string" ? metadata.thumbnailUrl : item.mediaAsset.publicId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(item.mediaAsset.publicId)}&sz=w2000` : null;
        return {
          id: item.id,
          name: item.alt || item.mediaAsset.alt || texts["archive.itemFallbackName"],
          text: item.caption ?? item.mediaAsset.caption ?? null,
          mediaType: item.mediaAsset.type === MediaType.VIDEO ? "VIDEO" : "IMAGE",
          src: item.mediaAsset.url,
          thumbnail,
          folder: typeof metadata.driveFolderName === "string" ? metadata.driveFolderName : collection.title,
        } satisfies NeighborhoodArchiveItem;
      }) ?? [];

    if (databaseItems.length > 0) return databaseItems;
    const driveItems = await driveFallback();
    return driveItems.length > 0 ? driveItems : fallbackNeighborhoodArchive;
  } catch {
    const driveItems = await driveFallback();
    return driveItems.length > 0 ? driveItems : fallbackNeighborhoodArchive;
  }
}

export async function getPageBySlug(locale: LocaleCode, slug: string): Promise<CmsPage | null> {
  noStore();
  const fallback = fallbackPages[locale]?.[slug] ?? fallbackPages[locale]?.home ?? null;
  const prisma = getPrisma();
  if (!prisma) return fallback;

  try {
    const page = await prisma.page.findUnique({
      where: { locale_slug: { locale: toPrismaLocale(locale), slug } },
      include: {
        sections: {
          where: { isVisible: true },
          orderBy: { sortOrder: "asc" },
        },
      },
    });

    if (!page || page.status !== PublishState.PUBLISHED) return fallback;

    return {
      id: page.id,
      locale: toLocaleCode(page.locale),
      slug: page.slug,
      title: page.title,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription ? normalizeAssociationName(page.seoDescription) : page.seoDescription,
      seoImage: page.seoImage,
      status: page.status,
      sections: page.sections.map((section) => ({
        id: section.id,
        type: section.type,
        variant: section.variant,
        sortOrder: section.sortOrder,
        isVisible: section.isVisible,
        content: normalizeContentText(asRecord(section.content)),
        settings: asRecord(section.settings),
        spacing: asRecord(section.spacing),
        background: asRecord(section.background),
        alignment: section.alignment,
      })),
    };
  } catch {
    return fallback;
  }
}

export async function getPagesForAdmin() {
  noStore();
  const prisma = getPrisma();
  if (!prisma) {
    return Object.values(fallbackPages.en).map((page) => ({
      id: page.id,
      title: page.title,
      slug: page.slug,
      locale: page.locale,
      status: page.status,
      sections: page.sections.length,
    }));
  }

  try {
    const pages = await prisma.page.findMany({
      include: { _count: { select: { sections: true } } },
      orderBy: [{ locale: "asc" }, { slug: "asc" }],
    });

    return pages.map((page) => ({
      id: page.id,
      title: page.title,
      slug: page.slug,
      locale: toLocaleCode(page.locale),
      status: page.status,
      sections: page._count.sections,
    }));
  } catch {
    return [];
  }
}
