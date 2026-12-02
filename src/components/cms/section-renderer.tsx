import { AnnouncementListSection } from "@/components/sections/announcement-list-section";
import { ContactSection } from "@/components/sections/contact-section";
import { CtaSection } from "@/components/sections/cta-section";
import { EventListSection } from "@/components/sections/event-list-section";
import { GalleryCollectionsSection } from "@/components/sections/gallery-collections-section";
import { GalleryGridSection } from "@/components/sections/gallery-grid-section";
import { HeritageStorySection } from "@/components/sections/heritage-story-section";
import { HeroSection } from "@/components/sections/hero-section";
import { ImageCarouselSection } from "@/components/sections/image-carousel-section";
import { MemberGridSection } from "@/components/sections/member-grid-section";
import { NeighborhoodArchiveSection } from "@/components/sections/neighborhood-archive-section";
import { NewsletterSection } from "@/components/sections/newsletter-section";
import { RichTextSection } from "@/components/sections/rich-text-section";
import { SectionFrame } from "@/components/sections/section-frame";
import { TextMarqueeSection } from "@/components/sections/text-marquee-section";
import { VideoSection } from "@/components/sections/video-section";
import { VideoScrollHeroSection } from "@/components/sections/video-scroll-hero-section";
import { getArticles, getEvents, getGalleryCollections, getMembers, getNeighborhoodArchiveItems } from "@/lib/cms-data";
import { pickTexts } from "@/lib/site-text";
import {
  ARCHIVE_TEXT_KEYS,
  CAROUSEL_TEXT_KEYS,
  CONTACT_TEXT_KEYS,
  EVENT_TEXT_KEYS,
  GALLERY_GRID_TEXT_KEYS,
  HERO_TEXT_KEYS,
  MEMBER_GRID_TEXT_KEYS,
  NEWSLETTER_TEXT_KEYS,
  PHOTO_GALLERY_TEXT_KEYS,
  RICH_TEXT_TEXT_KEYS,
} from "@/lib/site-text-keys";
import { getSiteTexts } from "@/lib/site-text-server";
import type { CmsSection, LocaleCode } from "@/types/cms";

export async function SectionRenderer({ section, locale }: { section: CmsSection; locale: LocaleCode }) {
  if (!section.isVisible) return null;
  // Shared strings (Site texts). One query per request, shared with the layout.
  const texts = await getSiteTexts(locale);

  switch (section.type) {
    case "hero":
      return <HeroSection section={section} texts={pickTexts(texts, HERO_TEXT_KEYS)} />;
    case "video_scroll_hero":
      return <VideoScrollHeroSection section={section} />;
    case "video":
      return <VideoSection section={section} posterAlt={texts["video.posterAlt"]} emptyText={texts["video.empty"]} />;
    case "rich_text":
      return <RichTextSection section={section} texts={pickTexts(texts, RICH_TEXT_TEXT_KEYS)} />;
    case "heritage_story":
    case "image_text":
      return <HeritageStorySection section={section} imageAltFallback={texts["story.imageAltFallback"]} />;
    case "text_marquee":
      return <TextMarqueeSection section={section} />;
    case "gallery_grid":
      return <GalleryGridSection section={section} texts={pickTexts(texts, GALLERY_GRID_TEXT_KEYS)} />;
    case "gallery_masonry": {
      const collections = await getGalleryCollections(locale);
      return <GalleryCollectionsSection section={section} collections={collections} texts={pickTexts(texts, PHOTO_GALLERY_TEXT_KEYS)} />;
    }
    case "neighborhood_archive": {
      const items = await getNeighborhoodArchiveItems(locale);
      return <NeighborhoodArchiveSection section={section} items={items} texts={pickTexts(texts, ARCHIVE_TEXT_KEYS)} />;
    }
    case "member_grid": {
      const members = await getMembers(locale);
      return <MemberGridSection section={section} members={members} texts={pickTexts(texts, MEMBER_GRID_TEXT_KEYS)} />;
    }
    case "event_list": {
      const events = await getEvents(locale);
      return <EventListSection section={section} events={events} texts={pickTexts(texts, EVENT_TEXT_KEYS)} />;
    }
    case "announcement_list": {
      const articles = await getArticles(locale);
      return <AnnouncementListSection section={section} articles={articles} emptyText={texts["announcements.empty"]} dateFallback={texts["announcements.dateFallback"]} />;
    }
    case "cta":
      return <CtaSection section={section} />;
    case "newsletter_signup":
      return <NewsletterSection section={section} texts={pickTexts(texts, NEWSLETTER_TEXT_KEYS)} />;
    case "contact_form":
      return <ContactSection section={section} texts={pickTexts(texts, CONTACT_TEXT_KEYS)} />;
    case "image_carousel":
      return <ImageCarouselSection section={section} texts={pickTexts(texts, CAROUSEL_TEXT_KEYS)} />;
    default:
      return (
        <SectionFrame section={section}>
          <div className="mx-auto max-w-4xl rounded-[var(--radius-card)] border border-black/10 bg-white p-6">
            <p className="text-sm uppercase tracking-[0.16em] text-black/45">{texts["misc.unsupportedSection"]}</p>
            <p className="mt-2 text-lg">{section.type}</p>
          </div>
        </SectionFrame>
      );
  }
}
