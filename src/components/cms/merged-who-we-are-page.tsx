import Image from "next/image";
import Link from "next/link";

import { FounderFlipCard } from "@/components/cms/founder-flip-card";
import { LoraScrollRuntime } from "@/components/cms/lora-scroll-runtime";
import { def, defItem, defLink, defList } from "@/lib/content-schema";
import type { FounderTexts } from "@/lib/site-text-keys";
import type { CmsImage, CmsPage, LocaleCode, MemberDto } from "@/types/cms";

type Props = {
  locale: LocaleCode;
  whoPage: CmsPage;
  whatPage: CmsPage | null;
  members: MemberDto[];
  /** Shared strings of the member cards (Site texts, group "Who we are"). */
  founderTexts: FounderTexts;
};

function body(content: Record<string, unknown> | undefined) {
  const value = content?.body;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  if (typeof value === "string" && value.trim()) return [value];
  return [];
}

function text(content: Record<string, unknown> | undefined, key: string, fallback = "") {
  const value = content?.[key];
  return typeof value === "string" && value.trim() ? value : fallback;
}

/** For keys added with the content schema: a stored string is used as written, even when empty. */
function label(content: Record<string, unknown> | undefined, key: string, fallback: string) {
  const value = content?.[key];
  return typeof value === "string" ? value : fallback;
}

function cta(content: Record<string, unknown> | undefined) {
  const value = content?.cta;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { label: "", href: "" };
  const record = value as Record<string, unknown>;
  return {
    label: typeof record.label === "string" ? record.label : "",
    href: typeof record.href === "string" ? record.href : "",
  };
}

function section(page: CmsPage | null | undefined, type: string, variant?: string) {
  return page?.sections.find((item) => item.type === type && (!variant || item.variant === variant));
}

function images(content: Record<string, unknown> | undefined): CmsImage[] {
  const value = content?.images;
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    .map((item) => ({
      src: typeof item.src === "string" ? item.src : defItem("merged.what", "images", "src"),
      alt: typeof item.alt === "string" ? item.alt : defItem("merged.what", "images", "alt"),
      caption: typeof item.caption === "string" ? item.caption : undefined,
    }))
    .filter((item, index, all) => all.findIndex((candidate) => candidate.src === item.src) === index);
}

const fallbackImages: CmsImage[] = defList<"merged.what", CmsImage>("merged.what", "images");

export function MergedWhoWeArePage({ locale, whoPage, whatPage, members, founderTexts }: Props) {
  const hero = section(whoPage, "hero");
  const whoBody = section(whoPage, "rich_text");
  const whatBody = section(whatPage, "rich_text") ?? section(whatPage, "hero");
  const whoParagraphs = body(whoBody?.content);
  const whatParagraphs = body(whatBody?.content);
  const gallery = images(whatBody?.content).length ? images(whatBody?.content) : fallbackImages;
  const visibleMembers = members.slice(0, 12);
  const isArabic = locale === "ar";
  const ctaBase = `/${locale}`;
  const heroTitle = label(hero?.content, "heroTitle", def("merged.whoHero", "heroTitle"));
  const heroTagline = text(hero?.content, "tagline", def("merged.whoHero", "tagline"));
  const heroSubtitle = text(hero?.content, "subtitle", def("merged.whoHero", "subtitle"));
  const heroPrimary = cta(hero?.content);
  const heroPrimaryDefault = defLink("merged.whoHero", "cta");
  const identityTitle = text(whoBody?.content, "title", def("merged.whoBody", "title"));
  const identitySubtitle = text(whoBody?.content, "subtitle", def("merged.whoBody", "subtitle"));
  const workTitle = text(whatBody?.content, "title", def("merged.what", "title"));
  const workSubtitle = text(whatBody?.content, "subtitle", def("merged.what", "subtitle"));

  return (
    <main className="lora-merged" dir={isArabic ? "rtl" : "ltr"}>
      <LoraScrollRuntime />
      <div className="lora-merged-bg" aria-hidden="true"><div className="lora-merged-bg__image" /></div>

      <section className="lora-merged-hero" id="top">
        <div className="lora-merged-hero__media">
          <Image src={gallery[0]?.src ?? "/lora/gallery/luweibdeh-flower.jpg"} alt={gallery[0]?.alt ?? label(whatBody?.content, "heroImageAlt", def("merged.what", "heroImageAlt"))} fill className="lora-merged-hero__image" priority sizes="100vw" />
        </div>
        <div className="lora-merged-hero__inner">
          <p className="lora-merged-eyebrow lora-merged-reveal">{heroTagline}</p>
          <h1 className="lora-merged-hero__title lora-merged-reveal"><span>{heroTitle}</span></h1>
          <p className="lora-merged-hero__sub lora-merged-reveal">{heroSubtitle}</p>
          <div className="lora-merged-actions lora-merged-reveal"><a href={heroPrimary.href || heroPrimaryDefault.href} className="lora-merged-btn lora-merged-btn--solid">{heroPrimary.label || heroPrimaryDefault.label}</a><a href="#members" className="lora-merged-btn lora-merged-btn--ghost">{label(hero?.content, "secondaryCtaLabel", def("merged.whoHero", "secondaryCtaLabel"))}</a></div>
        </div>
        <div className="lora-merged-scroll"><span /> {label(hero?.content, "scrollHint", def("merged.whoHero", "scrollHint"))}</div>
      </section>

      <section className="lora-merged-manifesto" id="identity">
        <p className="lora-merged-eyebrow lora-merged-reveal">{identitySubtitle}</p>
        <h2 className="lora-merged-reveal">{identityTitle}</h2>
        <p className="lora-merged-reveal">{whoParagraphs[0] ?? label(whoBody?.content, "leadFallback", def("merged.whoBody", "leadFallback"))}</p>
      </section>

      <section className="lora-merged-split">
        <div className="lora-merged-media lora-merged-reveal"><Image src={gallery[1]?.src ?? fallbackImages[1].src} alt={gallery[1]?.alt ?? label(whatBody?.content, "identityImageAlt", def("merged.what", "identityImageAlt"))} fill sizes="(min-width: 900px) 52vw, 100vw" /><span>{gallery[1]?.caption ?? label(whatBody?.content, "identityImageCaption", def("merged.what", "identityImageCaption"))}</span></div>
        <div className="lora-merged-copy"><p className="lora-merged-eyebrow lora-merged-reveal">{label(whoBody?.content, "identityEyebrow", def("merged.whoBody", "identityEyebrow"))}</p><h2 className="lora-merged-reveal">{identityTitle}</h2>{whoParagraphs.slice(0, 3).map((paragraph) => <p className="lora-merged-reveal" key={paragraph}>{paragraph}</p>)}<div className="lora-merged-meta lora-merged-reveal"><div><strong>{label(whoBody?.content, "statValue", def("merged.whoBody", "statValue"))}</strong><span>{label(whoBody?.content, "statLabel", def("merged.whoBody", "statLabel"))}</span></div></div></div>
      </section>

      <section className="lora-merged-split lora-merged-split--reverse" id="work">
        <div className="lora-merged-media lora-merged-reveal"><Image src={gallery[2]?.src ?? fallbackImages[2].src} alt={gallery[2]?.alt ?? label(whatBody?.content, "workImageAlt", def("merged.what", "workImageAlt"))} fill sizes="(min-width: 900px) 52vw, 100vw" /><span>{gallery[2]?.caption ?? label(whatBody?.content, "workImageCaption", def("merged.what", "workImageCaption"))}</span></div>
        <div className="lora-merged-copy"><p className="lora-merged-eyebrow lora-merged-reveal">{label(whatBody?.content, "workEyebrow", def("merged.what", "workEyebrow"))}</p><h2 className="lora-merged-reveal">{workTitle}</h2>{(whatParagraphs.length ? whatParagraphs : [workSubtitle]).slice(0, 4).map((paragraph) => <p className="lora-merged-reveal" key={paragraph}>{paragraph}</p>)}</div>
      </section>

      <section className="lora-merged-ritual lora-merged-founders" id="members">
        <div className="lora-merged-ritual__head"><p className="lora-merged-eyebrow">{label(hero?.content, "membersEyebrow", def("merged.whoHero", "membersEyebrow"))}</p><h2>{label(hero?.content, "membersTitle", def("merged.whoHero", "membersTitle"))}</h2></div>
        <div className="lora-merged-track-wrap"><div className="lora-merged-track lora-merged-founders__track">
          {visibleMembers.map((member) => <FounderFlipCard member={member} texts={founderTexts} key={member.id} />)}
        </div></div>
      </section>

      <section className="lora-merged-cta">
        <p className="lora-merged-eyebrow lora-merged-reveal">{label(hero?.content, "ctaEyebrow", def("merged.whoHero", "ctaEyebrow"))}</p><h2 className="lora-merged-reveal">{text(hero?.content, "ctaTitle", def("merged.whoHero", "ctaTitle"))}</h2><p className="lora-merged-reveal">{text(hero?.content, "ctaBody", def("merged.whoHero", "ctaBody"))}</p>
        <div className="lora-merged-actions lora-merged-reveal"><Link href={`${ctaBase}/photo-gallery`} className="lora-merged-btn lora-merged-btn--solid">{label(hero?.content, "ctaPrimaryLabel", def("merged.whoHero", "ctaPrimaryLabel"))}</Link><Link href={`${ctaBase}/neighborhood-archive`} className="lora-merged-btn lora-merged-btn--outline">{label(hero?.content, "ctaSecondaryLabel", def("merged.whoHero", "ctaSecondaryLabel"))}</Link></div>
      </section>
    </main>
  );
}
