/**
 * Site texts: every shared, user-visible string of the public site that does not belong to one
 * page section (header, footer small print, forms, gallery and archive labels, 404, SEO...).
 *
 * This registry is the single source of the default wording. The admin page "Site texts" lists
 * every key below; a row in the "SiteText" table overrides the default for one key and one
 * language, and a missing row falls back to the default here, so the site reads the same with an
 * empty table as it did when these strings were hardcoded in the components.
 *
 * Client-safe: no database or server imports in this file.
 */
import type { LocaleCode } from "@/types/cms";

export const SITE_TEXT_GROUPS = [
  "Header",
  "Navigation defaults",
  "Footer",
  "Who we are",
  "Join us form",
  "Invitation reply page",
  "Forms",
  "Gallery",
  "Archive",
  "Events and announcements",
  "Images and accessibility",
  "Errors",
  "SEO",
] as const;
export type SiteTextGroup = (typeof SITE_TEXT_GROUPS)[number];

export type SiteTextDef = {
  key: string;
  group: SiteTextGroup;
  /** Human label shown in the admin. */
  label: string;
  en: string;
  ar: string;
  /** Longer text: the admin shows a textarea. */
  multiline?: boolean;
  /** Extra help under the field (for example which {placeholders} can be used). */
  help?: string;
  /** Used where the site has no language (page not found, site-wide SEO defaults): only the English value is read. */
  enOnly?: boolean;
};

/** [key, label, en, ar?, options?]. When `ar` is omitted the Arabic site shows the same text as English (as it did before). */
type Row = readonly [key: string, label: string, en: string, ar?: string | null, options?: { multiline?: boolean; help?: string; enOnly?: boolean }];

function group<const R extends readonly Row[]>(name: SiteTextGroup, rows: R) {
  return rows.map((row) => ({
    key: row[0],
    group: name,
    label: row[1],
    en: row[2],
    ar: row[3] ?? row[2],
    multiline: row[4]?.multiline,
    help: row[4]?.help,
    enOnly: row[4]?.enOnly,
  })) as unknown as { [I in keyof R]: SiteTextDef & { key: R[I] extends Row ? R[I][0] : never } };
}

const YEAR_BRAND = "{year} is replaced by the current year and {brand} by the footer title.";
const NAME = "{name} is replaced by the member's name.";

const REGISTRY = [
  ...group("Header", [
    ["header.brand", "Brand name next to the logo", "LORA"],
    ["header.brandSub", "Small line under the brand name", "Luweibdeh", "اللويبدة"],
    ["header.languageSwitch", "Language switch link", "ar", "en", { help: "The English site shows the English value (a link to Arabic); the Arabic site shows the Arabic value." }],
    ["header.homeAria", "Logo link description (screen readers)", "LORA home"],
    ["header.logoAlt", "Logo image description", "LORA logo"],
    ["header.toggleNav", "Mobile menu button description (screen readers)", "Toggle navigation"],
  ]),
  ...group("Navigation defaults", [
    ["nav.whoWeAre", "Who we are (used when Navigation has no item for this page)", "WHO WE ARE", "من نحن"],
    ["nav.photoGallery", "Photo gallery (used when Navigation has no item for this page)", "PHOTO GALLERY", "معرض الصور"],
    ["nav.neighborhoodArchive", "Neighborhood archive (used when Navigation has no item for this page)", "NEIGHBORHOOD ARCHIVE", "أرشيف الحي"],
    ["nav.joinUs", "Join us (used when Navigation has no item for this page)", "JOIN US", "انضم إلينا"],
  ]),
  ...group("Footer", [
    ["footer.copyright", "Copyright line", "©{year} {brand}. All rights reserved.", null, { help: YEAR_BRAND }],
    ["footer.credit", "Credit line (used when the Footer page has no credit)", "Website built by Zworks, Dubai"],
    ["footer.brand", "Footer title (used when the Footer page has no column)", "LORA"],
    ["footer.description", "Footer description (used when the Footer page has no text)", "Luweibdeh old residents association"],
    ["footer.location", "Location (used when the Footer page has no location)", "Amman, Paris square"],
    ["footer.phone", "Phone (used when the Footer page has no phone)", "+962 7 7930 6500"],
    ["footer.email", "Email (used when the Footer page has no email)", "info@lorajo.org"],
    ["footer.instagramUrl", "Instagram link (used when the Footer page has none)", "https://www.instagram.com/lora.amman?utm_source=ig_web_button_share_sheet&igsh=ZDNlZDc0MzIxNw=="],
    ["footer.facebookUrl", "Facebook link (used when the Footer page has none)", "https://www.facebook.com/lora.amman"],
    ["footer.social.email", "Email icon description (screen readers)", "Email"],
    ["footer.social.instagram", "Instagram icon description (screen readers)", "Instagram"],
    ["footer.social.facebook", "Facebook icon description (screen readers)", "Facebook"],
    ["footer.social.linkedin", "LinkedIn icon description (screen readers)", "LinkedIn"],
    ["footer.social.x", "X icon description (screen readers)", "X"],
    ["footer.logoAlt", "Footer logo image description", "LORA logo"],
  ]),
  ...group("Who we are", [
    ["founder.defaultTitle", "Member card: title shown when a member has no title", "Founding member"],
    ["founder.ariaReadDetails", "Member card: description while the photo is shown (screen readers)", "{name}. Click to read details.", null, { help: NAME }],
    ["founder.ariaShowPhoto", "Member card: description while the details are shown (screen readers)", "{name}. Click to show photo.", null, { help: NAME }],
    ["members.previous", "Members slider: previous button description (screen readers)", "Previous testimonial"],
    ["members.next", "Members slider: next button description (screen readers)", "Next testimonial"],
  ]),
  ...group("Join us form", [
    ["join.eyebrow", "Small heading above the title", "Join Us"],
    ["join.title", "Page title", "Membership Application Form"],
    ["join.subtitle", "Line under the title", "طلب إنتساب"],
    ["join.s1.number", "Part 1: number", "01"],
    ["join.s1.title", "Part 1: title", "Applicant details"],
    ["join.s1.subtitle", "Part 1: line under the title", "بيانات طالب الإنتساب"],
    ["join.field.name", "Field label: name", "Name / الاسم"],
    ["join.field.birthYear", "Field label: year of birth", "Date of Birth Year / سنة الميلاد"],
    ["join.field.postalAddress", "Field label: postal address", "Postal Address / العنوان البريدي"],
    ["join.field.mobile", "Field label: mobile", "Mobile / الخلوي"],
    ["join.field.email", "Field label: email", "Email / البريد الإلكتروني"],
    ["join.field.website", "Field label: website", "Website / الموقع الإلكتروني"],
    ["join.field.profession", "Field label: profession", "Profession / المهنة"],
    ["join.field.hobbies", "Field label: hobbies", "Hobbies / النشاطات والهوايات"],
    ["join.field.relation", "Field label: relation to Jabal Luweibdeh", "Relation to Jabal Luweibdeh / ماهي علاقتك بجبل اللويبدة"],
    ["join.field.applicationYear", "Field label: application year", "Application Year / سنة تقديم الطلب"],
    ["join.yearPlaceholder", "Hint inside the two year boxes", "YYYY"],
    ["join.s2.number", "Part 2: number", "02"],
    ["join.s2.title", "Part 2: title", "Recommendations"],
    ["join.s2.subtitle", "Part 2: line under the title", "تزكية عضوين من مجلس الإدارة"],
    ["join.field.recommendationOne", "Field label: first recommendation", "Recommendation 1 Name / الاسم"],
    ["join.field.recommendationTwo", "Field label: second recommendation", "Recommendation 2 Name / الاسم"],
    ["join.s3.number", "Part 3: number", "03"],
    ["join.s3.title", "Part 3: title", "Membership type"],
    ["join.s3.subtitle", "Part 3: line under the title", "نوع العضوية"],
    ["join.option.full", "Membership choice 1: first line", "Full Member"],
    ["join.option.fullSecond", "Membership choice 1: second line", "عضو عامل"],
    ["join.option.honorary", "Membership choice 2: first line", "Honorary Member"],
    ["join.option.honorarySecond", "Membership choice 2: second line", "عضو شرف"],
    ["join.option.supporting", "Membership choice 3: first line", "Supporting Member"],
    ["join.option.supportingSecond", "Membership choice 3: second line", "عضو مؤازر"],
    ["join.submit", "Submit button", "Submit application"],
    ["join.sending", "Submit button while sending", "Sending..."],
    ["join.success", "Message after a successful application", "Application received."],
    ["join.error", "Message when sending fails for an unknown reason", "Submission failed."],
    ["join.errorRateLimit", "Message when too many applications are sent in a minute", "Rate limit exceeded"],
    ["join.errorUnavailable", "Message when the application cannot be saved", "Database is unavailable. Application could not be saved."],
  ]),
  ...group("Invitation reply page", [
    ["rsvp.yes", "Button: attending", "Attending", "سأحضر"],
    ["rsvp.no", "Button: not attending", "Not attending", "أعتذر عن الحضور"],
    ["rsvp.thanksYes", "Message after answering yes", "You are attending. Thank you, we look forward to seeing you.", "تم تسجيل حضوركم. شكراً لكم، بانتظاركم."],
    ["rsvp.thanksNo", "Message after answering no", "You will not be attending. Thank you for letting us know.", "تم تسجيل اعتذاركم. شكراً لإبلاغنا."],
    ["rsvp.recordedAt", "Line with the time of the answer", "Recorded {time}", "تم التسجيل {time}", { help: "{time} is replaced by the date and time of the answer." }],
    ["rsvp.change", "Link to change the answer", "Change my answer", "تغيير إجابتي"],
    ["rsvp.party", "Field label: number of guests", "How many guests, including you", "عدد الضيوف بمن فيهم أنتم"],
    ["rsvp.note", "Field label: note", "Note (optional)", "ملاحظة (اختياري)"],
    ["rsvp.notePlaceholder", "Hint inside the note box", "Anything you would like us to know", "أي أمر ترغبون في إبلاغنا به"],
    ["rsvp.save", "Save button", "Save", "حفظ"],
    ["rsvp.saving", "Save button while saving", "Saving...", "جارٍ الحفظ..."],
    ["rsvp.savedDetails", "Save button after saving", "Saved", "تم الحفظ"],
    ["rsvp.sending", "Text while an answer is being sent", "Sending...", "جارٍ الإرسال..."],
    ["rsvp.recording", "Text while an answer from the message link is being recorded", "Recording your answer...", "جارٍ تسجيل إجابتكم..."],
    ["rsvp.closed", "Message when replies are closed", "Responses for this event are now closed. Please contact the association if you need to make a change.", "تم إغلاق باب الردود على هذه الدعوة. يرجى التواصل مع الجمعية لإجراء أي تعديل.", { multiline: true }],
    ["rsvp.errorGeneric", "Message when the answer could not be sent", "We could not send your answer. Please try again.", "تعذر إرسال إجابتكم. يرجى المحاولة مرة أخرى."],
    ["rsvp.errorRate", "Message after too many attempts", "Too many attempts. Please wait a moment and try again.", "محاولات كثيرة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى."],
    ["rsvp.saveCard", "Link to save the invitation card", "Save invitation", "حفظ الدعوة"],
    ["rsvp.cardAlt", "Invitation card description (screen readers)", "Invitation for {name}", "دعوة {name}", { help: "{name} is replaced by the guest's name." }],
    ["rsvp.invitationFor", "Text version of the card: line above the guest's name", "A personal invitation for", "دعوة خاصة إلى"],
    ["rsvp.brand", "Text version of the card: association name", "Luweibdeh Old Residents Association", "جمعية سكان جبل اللويبدة القدامى"],
    ["rsvp.date", "Text version of the card: date label", "Date", "التاريخ"],
    ["rsvp.time", "Text version of the card: time label", "Time", "الوقت"],
    ["rsvp.location", "Text version of the card: location label", "Location", "المكان"],
  ]),
  ...group("Forms", [
    ["newsletter.namePlaceholder", "Newsletter: hint inside the name box", "Name"],
    ["newsletter.emailPlaceholder", "Newsletter: hint inside the email box", "Email"],
    ["newsletter.subscribed", "Newsletter: button text after subscribing", "Subscribed"],
    ["newsletter.error", "Newsletter: message when sending fails", "Submission failed."],
    ["contact.namePlaceholder", "Contact form: hint inside the name box", "Name"],
    ["contact.emailPlaceholder", "Contact form: hint inside the email box", "Email"],
    ["contact.phonePlaceholder", "Contact form: hint inside the phone box", "Phone"],
    ["contact.subjectPlaceholder", "Contact form: hint inside the subject box", "Subject"],
    ["contact.messagePlaceholder", "Contact form: hint inside the message box", "Message"],
    ["contact.send", "Contact form: send button", "Send"],
    ["contact.sent", "Contact form: button text after sending", "Sent"],
    ["contact.error", "Contact form: message when sending fails", "Submission failed."],
  ]),
  ...group("Gallery", [
    ["gallery.filterAll", "Photo gallery: filter button for all photos", "All"],
    ["gallery.filterHistorical", "Photo gallery: historical photos filter (used when the collection has no title)", "Historical Pics"],
    ["gallery.filterLandmarks", "Photo gallery: landmarks filter (used when the collection has no title)", "Landmarks"],
    ["gallery.filterFigures", "Photo gallery: famous figures filter (used when the collection has no title)", "Famous Figures"],
    ["gallery.filtersAria", "Photo gallery: filter row description (screen readers)", "Photo gallery categories"],
    ["gallery.empty", "Photo gallery: message when there are no photos", "No gallery images available."],
    ["gallery.closeImage", "Photo gallery: close button description (screen readers)", "Close image"],
    ["gallery.previousImage", "Photo gallery: previous button description (screen readers)", "Previous image"],
    ["gallery.nextImage", "Photo gallery: next button description (screen readers)", "Next image"],
    ["galleryGrid.imageCaption", "Image grid: caption for a photo without a caption", "Image {n}", null, { help: "{n} is replaced by the photo number." }],
    ["galleryGrid.close", "Image grid: close button description (screen readers)", "Close gallery image"],
    ["carousel.previous", "Image carousel: previous button description (screen readers)", "Previous slide"],
    ["carousel.next", "Image carousel: next button description (screen readers)", "Next slide"],
  ]),
  ...group("Archive", [
    ["archive.searchPlaceholder", "Hint inside the search box", "Search by name"],
    ["archive.searchAria", "Search box description (screen readers)", "Search archive by name"],
    ["archive.namesLibrary", "Heading of the names list", "Names library"],
    ["archive.records", "Heading above the records", "Archive records"],
    ["archive.shown", "Counter next to the heading", "{count} shown", null, { help: "{count} is replaced by the number of records shown." }],
    ["archive.noMatch", "Message when the search finds nothing", "No archive records match this name."],
    ["archive.badgeVideo", "Badge on a video", "Video"],
    ["archive.badgePicture", "Badge on a picture", "Picture"],
    ["archive.itemFallbackName", "Name shown for a record without a name", "Archive item"],
  ]),
  ...group("Events and announcements", [
    ["events.empty", "Events: message when there are no events", "No published events yet."],
    ["events.viewDetails", "Events: card button (used when the event has no button text)", "View details"],
    ["events.defaultHeading", "Events: card heading (used when the event has no summary)", "LORA event"],
    ["events.defaultDescription", "Events: card text (used when the event has no description)", "Details will be shared by LORA."],
    ["events.locationTba", "Events: text when the event has no location", "Location to be announced"],
    ["events.timeTba", "Events: text when the event has no time", "Time to be announced"],
    ["events.yearLabel", "Events: small label above the year on the card", "YEAR"],
    ["events.openVideo", "Events: video link in the details window", "Open video"],
    ["events.openInvitation", "Events: invitation link in the details window", "Open invitation"],
    ["events.closeDetails", "Events: close button description (screen readers)", "Close event details"],
    ["announcements.empty", "Announcements: message when there are none", "No published announcements yet."],
    ["announcements.dateFallback", "Announcements: label on a card without a date", "Announcement"],
  ]),
  ...group("Images and accessibility", [
    ["hero.scrubAria", "Scrolling banner description (screen readers)", "Cinematic scroll-scrubbed hero"],
    ["hero.logoAlt", "Banner logo image description", "LORA logo"],
    ["hero.imageAltFallback", "Banner image description (used when the banner has no tagline)", "LORA heritage image"],
    ["story.imageAltFallback", "Story image description (used when the story has no title)", "LORA heritage story"],
    ["video.posterAlt", "Video poster description (used when the video has no title)", "Video poster"],
    ["video.empty", "Video block: text shown when no video or poster is set", "Add a video URL or poster image in the admin page editor."],
    ["media.parallaxAlt", "Zooming photos: description for a photo without one", "Parallax image {n}", null, { help: "{n} is replaced by the photo number." }],
    ["misc.unsupportedSection", "Label of a block type the site cannot show", "Unsupported section"],
  ]),
  ...group("Errors", [
    ["notFound.code", "Page not found: big number", "404", null, { enOnly: true }],
    ["notFound.message", "Page not found: message", "This page could not be found.", null, { enOnly: true }],
    ["notFound.title", "Page not found: browser tab title", "404: This page could not be found.", null, { enOnly: true }],
  ]),
  ...group("SEO", [
    ["seo.siteName", "Site name (browser tab suffix and link previews)", "L.O.R.A"],
    ["seo.defaultTitle", "Default page title", "L.O.R.A | Luweibdeh Old Residents Association", null, { enOnly: true }],
    ["seo.defaultDescription", "Default page description (search results and link previews)", "L.O.R.A preserves Jabal Al-Luweibdeh's heritage architecture, greenery, cultural memory, and community life in Amman, Jordan.", null, { multiline: true }],
    ["seo.ogImageAlt", "Default link preview image description", "Jabal Al-Luweibdeh heritage and public memory", null, { enOnly: true }],
    ["join.seoTitle", "Join us page: title", "Join L.O.R.A | Membership Application"],
    ["join.seoDescription", "Join us page: description", "Apply to join Luweibdeh Old Residents Association and support heritage preservation, cultural memory, and community life in Jabal Al-Luweibdeh.", null, { multiline: true }],
    ["join.ogAlt", "Join us page: link preview image description", "Join L.O.R.A"],
  ]),
] as const;

export type SiteTextKey = (typeof REGISTRY)[number]["key"];
export type SiteTexts = Record<SiteTextKey, string>;

export const SITE_TEXT_REGISTRY: readonly SiteTextDef[] = REGISTRY;
export const SITE_TEXT_MAX_LENGTH = 2000;

const BY_KEY = new Map<string, SiteTextDef>(SITE_TEXT_REGISTRY.map((def) => [def.key, def]));

export function isSiteTextKey(key: unknown): key is SiteTextKey {
  return typeof key === "string" && BY_KEY.has(key);
}

export function siteTextDef(key: string): SiteTextDef | undefined {
  return BY_KEY.get(key);
}

/** The built-in wording for one key and one language. */
export function siteTextDefault(key: SiteTextKey, locale: LocaleCode): string {
  const def = BY_KEY.get(key);
  if (!def) return "";
  return locale === "ar" ? def.ar : def.en;
}

/** All defaults for one language. */
export function defaultSiteTexts(locale: LocaleCode): SiteTexts {
  const out = {} as SiteTexts;
  for (const def of SITE_TEXT_REGISTRY) out[def.key as SiteTextKey] = locale === "ar" ? def.ar : def.en;
  return out;
}

/** Defaults overlaid with stored rows. Rows with an unknown key or a non-string value are ignored. */
export function resolveSiteTexts(locale: LocaleCode, rows: ReadonlyArray<{ key: string; value: unknown }>): SiteTexts {
  const out = defaultSiteTexts(locale);
  for (const row of rows) {
    if (isSiteTextKey(row.key) && typeof row.value === "string") out[row.key] = row.value;
  }
  return out;
}

/** Replaces {placeholders}. Unknown placeholders are left as written. */
export function fillText(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}

/** `t("footer.copyright", { year: 2026, brand: "LORA" })` */
export function makeT(texts: SiteTexts) {
  return (key: SiteTextKey, values?: Record<string, string | number>) => (values ? fillText(texts[key], values) : texts[key]);
}

/** Strings passed to client components: the subset of keys they need. */
export function pickTexts<K extends SiteTextKey>(texts: SiteTexts, keys: readonly K[]): Pick<SiteTexts, K> {
  const out = {} as Pick<SiteTexts, K>;
  for (const key of keys) out[key] = texts[key];
  return out;
}

/** Strips control characters (keeps new lines and tabs) and clamps the length. */
export function cleanSiteTextValue(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, SITE_TEXT_MAX_LENGTH);
}
