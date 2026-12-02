/**
 * Which site texts each client component needs. Server components pick exactly these keys
 * (`pickTexts(texts, HEADER_TEXT_KEYS)`) so only the needed strings travel to the browser.
 */
import type { SiteTextKey, SiteTexts } from "@/lib/site-text";

const keys = <const K extends readonly SiteTextKey[]>(list: K) => list;

export const HEADER_TEXT_KEYS = keys(["header.brand", "header.brandSub", "header.languageSwitch", "header.homeAria", "header.logoAlt", "header.toggleNav"]);
export type HeaderTexts = Pick<SiteTexts, (typeof HEADER_TEXT_KEYS)[number]>;

export const FOOTER_TEXT_KEYS = keys([
  "footer.copyright",
  "footer.credit",
  "footer.brand",
  "footer.description",
  "footer.location",
  "footer.phone",
  "footer.email",
  "footer.instagramUrl",
  "footer.facebookUrl",
  "footer.social.email",
  "footer.social.instagram",
  "footer.social.facebook",
  "footer.social.linkedin",
  "footer.social.x",
  "footer.logoAlt",
]);
export type FooterTexts = Pick<SiteTexts, (typeof FOOTER_TEXT_KEYS)[number]>;

export const FOUNDER_TEXT_KEYS = keys(["founder.defaultTitle", "founder.ariaReadDetails", "founder.ariaShowPhoto"]);
export type FounderTexts = Pick<SiteTexts, (typeof FOUNDER_TEXT_KEYS)[number]>;

export const MEMBER_GRID_TEXT_KEYS = keys(["founder.defaultTitle", "members.previous", "members.next"]);
export type MemberGridTexts = Pick<SiteTexts, (typeof MEMBER_GRID_TEXT_KEYS)[number]>;

export const JOIN_TEXT_KEYS = keys([
  "join.eyebrow",
  "join.title",
  "join.subtitle",
  "join.s1.number",
  "join.s1.title",
  "join.s1.subtitle",
  "join.field.name",
  "join.field.birthYear",
  "join.field.postalAddress",
  "join.field.mobile",
  "join.field.email",
  "join.field.website",
  "join.field.profession",
  "join.field.hobbies",
  "join.field.relation",
  "join.field.applicationYear",
  "join.yearPlaceholder",
  "join.s2.number",
  "join.s2.title",
  "join.s2.subtitle",
  "join.field.recommendationOne",
  "join.field.recommendationTwo",
  "join.s3.number",
  "join.s3.title",
  "join.s3.subtitle",
  "join.option.full",
  "join.option.fullSecond",
  "join.option.honorary",
  "join.option.honorarySecond",
  "join.option.supporting",
  "join.option.supportingSecond",
  "join.submit",
  "join.sending",
  "join.success",
  "join.error",
  "join.errorRateLimit",
  "join.errorUnavailable",
]);
export type JoinTexts = Pick<SiteTexts, (typeof JOIN_TEXT_KEYS)[number]>;

export const NEWSLETTER_TEXT_KEYS = keys(["newsletter.namePlaceholder", "newsletter.emailPlaceholder", "newsletter.subscribed", "newsletter.error"]);
export type NewsletterTexts = Pick<SiteTexts, (typeof NEWSLETTER_TEXT_KEYS)[number]>;

export const CONTACT_TEXT_KEYS = keys([
  "contact.namePlaceholder",
  "contact.emailPlaceholder",
  "contact.phonePlaceholder",
  "contact.subjectPlaceholder",
  "contact.messagePlaceholder",
  "contact.send",
  "contact.sent",
  "contact.error",
]);
export type ContactTexts = Pick<SiteTexts, (typeof CONTACT_TEXT_KEYS)[number]>;

export const PHOTO_GALLERY_TEXT_KEYS = keys([
  "gallery.filterAll",
  "gallery.filterHistorical",
  "gallery.filterLandmarks",
  "gallery.filterFigures",
  "gallery.filtersAria",
  "gallery.empty",
  "gallery.closeImage",
  "gallery.previousImage",
  "gallery.nextImage",
]);
export type PhotoGalleryTexts = Pick<SiteTexts, (typeof PHOTO_GALLERY_TEXT_KEYS)[number]>;

export const GALLERY_GRID_TEXT_KEYS = keys(["galleryGrid.imageCaption", "galleryGrid.close"]);
export type GalleryGridTexts = Pick<SiteTexts, (typeof GALLERY_GRID_TEXT_KEYS)[number]>;

export const CAROUSEL_TEXT_KEYS = keys(["carousel.previous", "carousel.next"]);
export type CarouselTexts = Pick<SiteTexts, (typeof CAROUSEL_TEXT_KEYS)[number]>;

export const ARCHIVE_TEXT_KEYS = keys([
  "archive.searchPlaceholder",
  "archive.searchAria",
  "archive.namesLibrary",
  "archive.records",
  "archive.shown",
  "archive.noMatch",
  "archive.badgeVideo",
  "archive.badgePicture",
]);
export type ArchiveTexts = Pick<SiteTexts, (typeof ARCHIVE_TEXT_KEYS)[number]>;

export const EVENT_TEXT_KEYS = keys([
  "events.empty",
  "events.viewDetails",
  "events.defaultHeading",
  "events.defaultDescription",
  "events.locationTba",
  "events.timeTba",
  "events.yearLabel",
  "events.openVideo",
  "events.openInvitation",
  "events.closeDetails",
]);
export type EventTexts = Pick<SiteTexts, (typeof EVENT_TEXT_KEYS)[number]>;

export const RICH_TEXT_TEXT_KEYS = keys(["media.parallaxAlt"]);
export type RichTextTexts = Pick<SiteTexts, (typeof RICH_TEXT_TEXT_KEYS)[number]>;

export const HERO_TEXT_KEYS = keys(["hero.scrubAria", "hero.logoAlt", "hero.imageAltFallback"]);
export type HeroTexts = Pick<SiteTexts, (typeof HERO_TEXT_KEYS)[number]>;

export const RSVP_TEXT_KEYS = keys([
  "rsvp.yes",
  "rsvp.no",
  "rsvp.thanksYes",
  "rsvp.thanksNo",
  "rsvp.recordedAt",
  "rsvp.change",
  "rsvp.party",
  "rsvp.note",
  "rsvp.notePlaceholder",
  "rsvp.save",
  "rsvp.saving",
  "rsvp.savedDetails",
  "rsvp.sending",
  "rsvp.recording",
  "rsvp.closed",
  "rsvp.errorGeneric",
  "rsvp.errorRate",
  "rsvp.saveCard",
  "rsvp.cardAlt",
  "rsvp.invitationFor",
  "rsvp.brand",
  "rsvp.date",
  "rsvp.time",
  "rsvp.location",
]);
export type RsvpTexts = Pick<SiteTexts, (typeof RSVP_TEXT_KEYS)[number]>;
