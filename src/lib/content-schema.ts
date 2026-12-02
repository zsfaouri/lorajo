/**
 * Field schemas for page section content.
 *
 * For every section type (and for the merged "Who we are" page) this file lists the fields the
 * public component reads, a human label for the admin form, and the DEFAULT the component uses
 * when the field is missing. The components import their defaults from here (`def`, `defList`,
 * `defLink`), so a default exists in exactly one place and the admin form can show it.
 *
 * Client-safe: no database or server imports in this file.
 */
import { siteTextDefault } from "@/lib/site-text";

export type FieldKind = "text" | "textarea" | "paragraphs" | "link" | "image" | "list";

export type FieldDef = {
  /** Key inside the section's `content` (or `settings`) JSON. */
  key: string;
  label: string;
  kind: FieldKind;
  /** What the public site shows when the key is missing. */
  default: unknown;
  /** Where the value is stored. Almost everything is in `content`. */
  store?: "content" | "settings";
  help?: string;
  /** For `paragraphs`: "lines" are short single-line items, "images" are image addresses. */
  itemStyle?: "paragraphs" | "lines" | "images";
  /** For `list`: the sub-fields of one item. */
  itemFields?: readonly FieldDef[];
  /** For `list`: what one item is called in the admin ("Photo"). */
  itemLabel?: string;
  /** The public component shows the default again when this field is saved empty. */
  emptyUsesDefault?: boolean;
  /** When the key is missing the site shows the value of this other content field instead. */
  fallbackKey?: string;
};

export type SectionSchema = {
  /** Friendly name of the block. */
  label: string;
  /** "appears on the page as: ..." */
  appearsAs: string;
  fields: readonly FieldDef[];
};

export const IMAGE_HELP = "Paste an image address. To use an uploaded image: Media, then Copy URL.";

const LINK_EMPTY = { label: "", href: "" } as const;

const photoItem = (src: string, alt: string) =>
  [
    { key: "src", label: "Image address", kind: "image", default: src, help: IMAGE_HELP },
    { key: "alt", label: "Description (for screen readers)", kind: "text", default: alt },
    { key: "caption", label: "Caption", kind: "text", default: "" },
  ] as const satisfies readonly FieldDef[];

const MERGED_FALLBACK_IMAGES = [
  { src: "/lora/gallery/luweibdeh-flower.jpg", alt: "Luweibdeh flower", caption: "Local memory" },
  { src: "/lora/gallery/square-de-paris.jpg", alt: "Paris Square", caption: "Public space" },
  { src: "/lora/gallery/dar-al-anda-art-gallery.jpg", alt: "Dar Al-Anda", caption: "Cultural activity" },
  { src: "/lora/gallery/blue-house-4.jpg", alt: "Blue House", caption: "Historical architecture" },
  { src: "/lora/gallery/alsaadi-mosque.jpg", alt: "Al Saadi Mosque", caption: "Heritage landmark" },
  { src: "/lora/gallery/luzmila-hospital.jpg", alt: "Luzmila Hospital", caption: "Neighborhood landmark" },
] as const;

const WHAT_WE_DO_DEFAULT_IMAGES = [
  { src: "/lora/gallery/dar-al-anda-art-gallery.jpg", alt: "Dar Al-Anda", caption: "Cultural activity" },
  { src: "/lora/gallery/square-de-paris.jpg", alt: "Paris Square", caption: "Public space" },
  { src: "/lora/gallery/alsaadi-mosque.jpg", alt: "Al Saadi Mosque", caption: "Heritage landmark" },
  { src: "/lora/gallery/blue-house-4.jpg", alt: "Blue House", caption: "Historical architecture" },
  { src: "/lora/gallery/luzmila-hospital.jpg", alt: "Luzmila Hospital", caption: "Neighborhood landmark" },
  { src: "/lora/gallery/luweibdeh-flower.jpg", alt: "Luweibdeh Flower", caption: "Local memory" },
  { src: "/lora/gallery/dscf0022.jpg", alt: "Luweibdeh street detail", caption: "Street detail" },
] as const;

const HERO_SCRUB_DEFAULT_FRAMES = [
  "/lora/gallery/luweibdeh-flower.jpg",
  "/lora/gallery/square-de-paris.jpg",
  "/lora/gallery/dar-al-anda-art-gallery.jpg",
  "/lora/gallery/blue-house-4.jpg",
  "/lora/gallery/alsaadi-mosque.jpg",
  "/lora/gallery/luzmila-hospital.jpg",
  "/lora/gallery/dscf0022.jpg",
  "/lora/gallery/luweibdeh-flower-2.jpg",
] as const;

const EMPTY_USES_DEFAULT = "If you clear this field the site shows the default text again.";

export const SECTION_SCHEMAS = {
  // ---- hero (four looks, chosen by the section variant) ----
  "hero.editorial_fullscreen": {
    label: "Scrolling banner",
    appearsAs: "A tall banner: one large word above the picture and one below it, while the pictures change as the visitor scrolls.",
    fields: [
      { key: "titleTop", store: "settings", label: "Large word above the picture", kind: "text", default: "LORA", fallbackKey: "title" },
      { key: "title", label: "Title (used above the picture when the field before is not set)", kind: "text", default: "LORA" },
      { key: "titleBottom", store: "settings", label: "Large word below the picture", kind: "text", default: "LUWEIBDEH" },
      { key: "heroScrubFrames", store: "settings", label: "Pictures shown while scrolling", kind: "paragraphs", itemStyle: "images", default: HERO_SCRUB_DEFAULT_FRAMES, help: IMAGE_HELP },
    ],
  },
  "hero.split_text_image": {
    label: "Banner with text and picture side by side",
    appearsAs: "A small green heading and a large title on one side, a picture on the other.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA" },
      { key: "title", label: "Title", kind: "text", default: "" },
      { key: "image", label: "Picture", kind: "image", default: "/lora/gallery/luweibdeh-flower.jpg", help: IMAGE_HELP },
    ],
  },
  "hero.centered_minimal": {
    label: "Centered banner",
    appearsAs: "A small green line with a large centered title under it.",
    fields: [
      { key: "subtitle", label: "Small line above the title", kind: "text", default: "" },
      { key: "title", label: "Title", kind: "text", default: "" },
    ],
  },
  "hero.default": {
    label: "Picture banner",
    appearsAs: "A full-height picture with the logo, a small line, a very large title, text and a button.",
    fields: [
      { key: "image", label: "Background picture", kind: "image", default: "/lora/gallery/luweibdeh-flower.jpg", help: IMAGE_HELP },
      { key: "logo", label: "Logo", kind: "image", default: "/lora/brand/lora-logo.png", help: IMAGE_HELP },
      { key: "eyebrow", label: "Small line above the title", kind: "text", default: "" },
      { key: "title", label: "Title", kind: "text", default: "LORA" },
      { key: "subtitle", label: "Line under the title", kind: "textarea", default: "" },
      { key: "tagline", label: "Tagline (yellow line)", kind: "text", default: "" },
      { key: "body", label: "Text", kind: "textarea", default: "" },
      { key: "cta", label: "Button", kind: "link", default: LINK_EMPTY, help: "The button is shown only when both the text and the link are filled in." },
    ],
  },
  video_scroll_hero: {
    label: "Video banner",
    appearsAs: "A video that grows while scrolling, with a title, a line and a tagline on top of it.",
    fields: [
      { key: "title", label: "Title", kind: "text", default: "LORA" },
      { key: "subtitle", label: "Line under the title", kind: "text", default: "Luweibdeh Old Residents Association" },
      { key: "tagline", label: "Tagline", kind: "text", default: "Our cultural heritage is our identity" },
      { key: "videoSrc", store: "settings", label: "Video file address (mp4)", kind: "text", default: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4" },
    ],
  },
  video: {
    label: "Video",
    appearsAs: "A small green heading, a title and text next to a video player.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "Video" },
      { key: "title", label: "Title", kind: "text", default: "Video" },
      { key: "body", label: "Text", kind: "textarea", default: "" },
      { key: "videoUrl", label: "Video link (YouTube, Vimeo or a video file)", kind: "text", default: "" },
      { key: "image", label: "Poster picture", kind: "image", default: "", help: IMAGE_HELP },
    ],
  },
  // ---- text ----
  "rich_text.default": {
    label: "Text",
    appearsAs: "Large paragraphs of text on a light background.",
    fields: [{ key: "body", label: "Paragraphs", kind: "paragraphs", default: [] }],
  },
  "rich_text.what_we_do_gallery": {
    label: "Text with zooming photos",
    appearsAs: "A small green heading, a large title and a line, then photos that zoom while scrolling, then the paragraphs as cards.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA" },
      { key: "title", label: "Title", kind: "text", default: "What we do ?" },
      { key: "subtitle", label: "Line under the title", kind: "textarea", default: "Community work for cultural, environmental, and heritage continuity." },
      { key: "images", label: "Photos (up to 7)", kind: "list", itemLabel: "Photo", default: WHAT_WE_DO_DEFAULT_IMAGES, itemFields: photoItem("/lora/gallery/dar-al-anda-art-gallery.jpg", "LORA What We Do image") },
      { key: "body", label: "Paragraphs", kind: "paragraphs", default: [] },
    ],
  },
  heritage_story: {
    label: "Story with picture",
    appearsAs: "A picture on one side; a small green label, a large title, text and a button on the other.",
    fields: [
      { key: "image", label: "Picture", kind: "image", default: "/lora/gallery/square-de-paris.jpg", help: IMAGE_HELP },
      { key: "label", label: "Small label above the title", kind: "text", default: "" },
      { key: "title", label: "Title", kind: "text", default: "" },
      { key: "body", label: "Text", kind: "textarea", default: "" },
      { key: "cta", label: "Button", kind: "link", default: LINK_EMPTY, help: "The button is shown only when both the text and the link are filled in." },
    ],
  },
  text_marquee: {
    label: "Moving line of words",
    appearsAs: "One line of short phrases that slides across the page.",
    fields: [{ key: "items", label: "Phrases", kind: "paragraphs", itemStyle: "lines", default: [] }],
  },
  // ---- galleries ----
  gallery_grid: {
    label: "Image grid",
    appearsAs: "A title with a small label on the right, then a grid of photos that open large when clicked.",
    fields: [
      { key: "title", label: "Title", kind: "text", default: "Gallery" },
      { key: "sideLabel", label: "Small label on the right", kind: "text", default: "Archive" },
      { key: "items", label: "Photos", kind: "list", itemLabel: "Photo", default: [], itemFields: photoItem("/lora/gallery/luweibdeh-flower.jpg", "LORA gallery image") },
    ],
  },
  gallery_masonry: {
    label: "Photo gallery",
    appearsAs: "The Photo Gallery page: small heading, title, a line of text, filter buttons and the photos. The photos themselves come from Gallery.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA Archive" },
      { key: "title", label: "Title", kind: "text", default: "Photo Gallery" },
      { key: "subtitle", label: "Line under the title", kind: "textarea", default: "Historical photos, landmarks, and public memory from Jabal Al-Luweibdeh." },
    ],
  },
  neighborhood_archive: {
    label: "Neighborhood archive",
    appearsAs: "The Neighborhood Archive page: small heading, large title, a line of text and the searchable records. The records come from the archive folder.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA archive" },
      { key: "title", label: "Title", kind: "text", default: "Neighborhood Archive" },
      { key: "subtitle", label: "Text next to the title", kind: "textarea", default: "A searchable library of neighborhood names, photographs, videos, and memory fragments from Jabal Al-Luweibdeh." },
    ],
  },
  image_carousel: {
    label: "Image carousel",
    appearsAs: "Photos in a row that slide left and right, each with a caption under it.",
    fields: [{ key: "items", label: "Photos", kind: "list", itemLabel: "Photo", default: [], itemFields: photoItem("/lora/gallery/luweibdeh-flower.jpg", "LORA carousel image") }],
  },
  // ---- lists ----
  member_grid: {
    label: "Members slider",
    appearsAs: "Member photos stacked like cards, with the name, the title and a quote next to them. The members come from Members.",
    fields: [
      {
        key: "quote",
        label: "Quote shown next to every member",
        kind: "textarea",
        default: "LORA's founding members bring together residents committed to preserving Luweibdeh's architecture, streets, greenery, and community life.",
        emptyUsesDefault: true,
        help: EMPTY_USES_DEFAULT,
      },
    ],
  },
  event_list: {
    label: "Events",
    appearsAs: "A small green heading, a large title, a line of text and the event cards. The events come from Events.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA" },
      { key: "title", label: "Title", kind: "text", default: "Events", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "subtitle", label: "Text next to the title", kind: "textarea", default: "Upcoming gatherings, meetings, and neighborhood programs.", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
    ],
  },
  announcement_list: {
    label: "Announcements",
    appearsAs: "A small green heading, a large title, a line of text and the announcement cards. The announcements come from Articles.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA" },
      { key: "title", label: "Title", kind: "text", default: "Announcements" },
      { key: "subtitle", label: "Text next to the title", kind: "textarea", default: "Latest updates from LORA." },
    ],
  },
  // ---- actions ----
  cta: {
    label: "Call to action",
    appearsAs: "A dark band with a small green heading, a large title, text and a green button.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "LORA" },
      { key: "title", label: "Title", kind: "text", default: "Call to action" },
      { key: "body", label: "Text", kind: "textarea", default: "" },
      { key: "cta", label: "Button", kind: "link", default: LINK_EMPTY, help: "The button is shown only when both the text and the link are filled in." },
    ],
  },
  newsletter_signup: {
    label: "Newsletter sign-up",
    appearsAs: "A dark band with a small green heading, a title, text and a sign-up form. The hints inside the boxes are in Site texts, group Forms.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "Newsletter" },
      { key: "title", label: "Title", kind: "text", default: "" },
      { key: "body", label: "Text", kind: "textarea", default: "" },
      { key: "buttonLabel", label: "Button text", kind: "text", default: "Subscribe" },
    ],
  },
  contact_form: {
    label: "Contact form",
    appearsAs: "A small green heading, a title and text next to a contact form. The hints inside the boxes are in Site texts, group Forms.",
    fields: [
      { key: "kicker", label: "Small heading above the title", kind: "text", default: "Contact" },
      { key: "title", label: "Title", kind: "text", default: "Contact LORA" },
      { key: "body", label: "Text", kind: "textarea", default: "" },
    ],
  },
  // ---- merged "Who we are" page (three stored sections feed one public page) ----
  "merged.whoHero": {
    label: "Who we are: banner, members heading and closing block",
    appearsAs: "Stored in the banner section of the Who we are page.",
    fields: [
      { key: "tagline", label: "Small line above the title", kind: "text", default: "luweibdeh old residents association", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "heroTitle", label: "Large title", kind: "text", default: "L.O.R.A" },
      { key: "subtitle", label: "Line under the title", kind: "text", default: "luweibdeh old residents association", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "cta", label: "First button", kind: "link", default: { label: "Who we are", href: "#identity" }, emptyUsesDefault: true, help: "Leave the link as #identity to scroll down to the Identity block. " + EMPTY_USES_DEFAULT },
      { key: "secondaryCtaLabel", label: "Second button (scrolls to the members)", kind: "text", default: "Founding members" },
      { key: "scrollHint", label: "Scroll hint at the bottom of the banner", kind: "text", default: "Scroll to explore" },
      { key: "membersEyebrow", label: "Small heading", kind: "text", default: "03 / People" },
      { key: "membersTitle", label: "Title", kind: "text", default: "Founding members" },
      { key: "ctaEyebrow", label: "Small heading", kind: "text", default: "Continue" },
      { key: "ctaTitle", label: "Title", kind: "text", default: "Explore the visual archive.", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "ctaBody", label: "Text", kind: "textarea", default: "Photo Gallery and Neighborhood Archive remain independent public tabs.", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "ctaPrimaryLabel", label: "First button (opens the Photo Gallery)", kind: "text", default: "Photo gallery" },
      { key: "ctaSecondaryLabel", label: "Second button (opens the Neighborhood Archive)", kind: "text", default: "Neighborhood archive" },
    ],
  },
  "merged.whoBody": {
    label: "Who we are: statement and Identity block",
    appearsAs: "Stored in the text section of the Who we are page.",
    fields: [
      { key: "subtitle", label: "Small heading", kind: "text", default: "Who we are / What we do / Founding members", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "title", label: "Headline (shown here and again in the Identity block)", kind: "textarea", default: "A neighborhood association for memory, care, and continuity.", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "leadFallback", label: "Paragraph shown under the headline when the paragraph list is empty", kind: "textarea", default: "LORA preserves Luweibdeh historical buildings, natural landscape, streets, and greenery while serving its community members." },
      { key: "identityEyebrow", label: "Small heading", kind: "text", default: "01 / Identity" },
      { key: "body", label: "Paragraphs", kind: "paragraphs", default: [], help: "The first paragraph is also shown under the headline of the statement. The Identity block shows the first three." },
      { key: "statValue", label: "Highlighted number", kind: "text", default: "2024" },
      { key: "statLabel", label: "Label under the number", kind: "text", default: "Established" },
    ],
  },
  "merged.what": {
    label: "Who we are: What we do block and page photos",
    appearsAs: "Stored in the text section of the What we do page.",
    fields: [
      { key: "workEyebrow", label: "Small heading", kind: "text", default: "02 / What we do" },
      { key: "title", label: "Headline", kind: "textarea", default: "Protecting heritage while keeping the neighborhood alive.", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      { key: "body", label: "Paragraphs", kind: "paragraphs", default: [], help: "The block shows the first four." },
      { key: "subtitle", label: "Text shown when the paragraph list is empty", kind: "textarea", default: "LORA strengthens belonging, protects shared heritage, and supports practical community initiatives.", emptyUsesDefault: true, help: EMPTY_USES_DEFAULT },
      {
        key: "images",
        label: "Photos",
        kind: "list",
        itemLabel: "Photo",
        default: MERGED_FALLBACK_IMAGES,
        itemFields: photoItem("/lora/gallery/square-de-paris.jpg", "LORA image"),
        help: "Photo 1 is the banner background, photo 2 is next to the Identity block and photo 3 is next to the What we do block. Captions are printed on photos 2 and 3.",
      },
      { key: "heroImageAlt", label: "Banner photo description (used when the photo list is empty)", kind: "text", default: "Luweibdeh" },
      { key: "identityImageAlt", label: "Identity photo description (used when there is no photo 2)", kind: "text", default: "Luweibdeh public space" },
      { key: "identityImageCaption", label: "Identity photo caption (used when photo 2 has no caption)", kind: "text", default: "Jabal Al-Luweibdeh" },
      { key: "workImageAlt", label: "What we do photo description (used when there is no photo 3)", kind: "text", default: "LORA work" },
      { key: "workImageCaption", label: "What we do photo caption (used when photo 3 has no caption)", kind: "text", default: "Community initiatives" },
    ],
  },
  // ---- footer column (Footer admin page) ----
  footer: {
    label: "Footer",
    appearsAs: "The block at the bottom of every page: description, location, phone, email, social icons and the credit line.",
    fields: [
      { key: "text", label: "Description under the title", kind: "textarea", default: siteTextDefault("footer.description", "en") },
      { key: "location", label: "Location", kind: "text", default: siteTextDefault("footer.location", "en") },
      { key: "phone", label: "Phone", kind: "text", default: siteTextDefault("footer.phone", "en") },
      { key: "email", label: "Email", kind: "text", default: siteTextDefault("footer.email", "en") },
      { key: "credit", label: "Credit line (bottom right)", kind: "text", default: siteTextDefault("footer.credit", "en") },
      { key: "socialLinks.instagram", label: "Instagram link", kind: "text", default: siteTextDefault("footer.instagramUrl", "en"), emptyUsesDefault: true, help: "If you clear this field the site uses the default link again (Site texts, group Footer)." },
      { key: "socialLinks.facebook", label: "Facebook link", kind: "text", default: siteTextDefault("footer.facebookUrl", "en"), emptyUsesDefault: true, help: "If you clear this field the site uses the default link again (Site texts, group Footer)." },
      { key: "socialLinks.linkedin", label: "LinkedIn link (the icon is hidden while this is empty)", kind: "text", default: "" },
      { key: "socialLinks.x", label: "X link (the icon is hidden while this is empty)", kind: "text", default: "" },
    ],
  },
} as const satisfies Record<string, SectionSchema>;

export type SchemaId = keyof typeof SECTION_SCHEMAS;
type FieldOf<S extends SchemaId> = (typeof SECTION_SCHEMAS)[S]["fields"][number];
export type FieldKey<S extends SchemaId> = FieldOf<S>["key"];
type KeyOfKind<S extends SchemaId, K extends FieldKind> = Extract<FieldOf<S>, { kind: K }>["key"];

export function getSchema(id: SchemaId): SectionSchema {
  return SECTION_SCHEMAS[id];
}

function field(id: SchemaId, key: string): FieldDef {
  const found = (SECTION_SCHEMAS[id].fields as readonly FieldDef[]).find((item) => item.key === key);
  if (!found) throw new Error(`content-schema: ${id} has no field "${key}"`);
  return found;
}

/** Default of a text, textarea or image field. Asking for a key the schema does not list is a compile error. */
export function def<S extends SchemaId>(id: S, key: KeyOfKind<S, "text" | "textarea" | "image">): string {
  return field(id, key).default as string;
}

/** Default of a paragraphs or list field (a fresh copy, safe to hand to React). */
export function defList<S extends SchemaId, T = string>(id: S, key: KeyOfKind<S, "paragraphs" | "list">): T[] {
  return (field(id, key).default as readonly T[]).map((item) => (typeof item === "object" && item ? { ...item } : item));
}

/** Default of a link field. */
export function defLink<S extends SchemaId>(id: S, key: KeyOfKind<S, "link">): { label: string; href: string } {
  return { ...(field(id, key).default as { label: string; href: string }) };
}

/** Default of one sub-field of a list item ("src", "alt"...). */
export function defItem<S extends SchemaId>(id: S, key: KeyOfKind<S, "list">, sub: string): string {
  const found = field(id, key).itemFields?.find((item) => item.key === sub);
  if (!found) throw new Error(`content-schema: ${id}.${key} has no item field "${sub}"`);
  return found.default as string;
}

/** Section types whose look depends on the variant. */
const VARIANT_SCHEMAS: Record<string, { variants: Record<string, SchemaId>; fallback: SchemaId }> = {
  hero: {
    variants: {
      editorial_fullscreen: "hero.editorial_fullscreen",
      split_text_image: "hero.split_text_image",
      centered_minimal: "hero.centered_minimal",
    },
    fallback: "hero.default",
  },
  rich_text: { variants: { what_we_do_gallery: "rich_text.what_we_do_gallery" }, fallback: "rich_text.default" },
};

const TYPE_ALIASES: Record<string, SchemaId> = { image_text: "heritage_story" };

/** The schema for a stored section, or null when the site has no component for that type. */
export function schemaIdFor(type: string, variant?: string | null): SchemaId | null {
  const byVariant = VARIANT_SCHEMAS[type];
  if (byVariant) return byVariant.variants[variant ?? ""] ?? byVariant.fallback;
  if (type in TYPE_ALIASES) return TYPE_ALIASES[type];
  if (type.includes(".") || type === "footer") return null;
  return type in SECTION_SCHEMAS ? (type as SchemaId) : null;
}

// ---------------------------------------------------------------------------------------------
// Merged "Who we are" page
// ---------------------------------------------------------------------------------------------

/** Slugs whose public address redirects to the merged Who we are page. */
export const MERGED_INTO_WHO_WE_ARE = ["what-we-do", "founding-members", "home"] as const;
export const MERGED_PAGE_SLUG = "who-we-are";

export type MergedSourceId = "whoHero" | "whoBody" | "what";

/** Where each part of the merged page is stored: the first VISIBLE section of one of `types` on page `slug`. */
export const MERGED_SOURCES: Record<MergedSourceId, { slug: string; types: readonly string[]; schema: SchemaId; createType: string; createVariant: string }> = {
  whoHero: { slug: "who-we-are", types: ["hero"], schema: "merged.whoHero", createType: "hero", createVariant: "centered_minimal" },
  whoBody: { slug: "who-we-are", types: ["rich_text"], schema: "merged.whoBody", createType: "rich_text", createVariant: "editorial_body" },
  what: { slug: "what-we-do", types: ["rich_text", "hero"], schema: "merged.what", createType: "rich_text", createVariant: "what_we_do_gallery" },
};

export type MergedBlock = {
  id: string;
  label: string;
  appearsAs: string;
  source: MergedSourceId;
  /** Field keys of the source schema shown in this block, in display order. */
  keys: readonly string[];
  /** Related admin page ("the member cards come from Members"). */
  related?: { label: string; href: string };
};

/** The blocks of the public Who we are page, top to bottom. */
export const MERGED_WHO_WE_ARE_BLOCKS: readonly MergedBlock[] = [
  {
    id: "banner",
    label: "1. Banner",
    appearsAs: "the full-screen banner at the top: a small line, the large title, a line under it, two buttons and the scroll hint.",
    source: "whoHero",
    keys: ["tagline", "heroTitle", "subtitle", "cta", "secondaryCtaLabel", "scrollHint"],
  },
  {
    id: "statement",
    label: "2. Statement",
    appearsAs: "the centered statement under the banner: a small heading, the large headline and one paragraph.",
    source: "whoBody",
    keys: ["subtitle", "title", "leadFallback"],
  },
  {
    id: "identity",
    label: "3. Identity",
    appearsAs: "the first photo-and-text block: the small heading \"01 / Identity\", the headline again, up to three paragraphs and the highlighted number.",
    source: "whoBody",
    keys: ["identityEyebrow", "body", "statValue", "statLabel"],
  },
  {
    id: "work",
    label: "4. What we do",
    appearsAs: "the second photo-and-text block: the small heading \"02 / What we do\", a headline and up to four paragraphs.",
    source: "what",
    keys: ["workEyebrow", "title", "body", "subtitle"],
  },
  {
    id: "members",
    label: "5. Founding members",
    appearsAs: "the dark sliding row of member cards with a small heading and a title.",
    source: "whoHero",
    keys: ["membersEyebrow", "membersTitle"],
    related: { label: "Names, titles, photos and biographies are edited in Members", href: "/admin/members" },
  },
  {
    id: "closing",
    label: "6. Closing block",
    appearsAs: "the last block before the footer: a small heading, a title, a line of text and two buttons.",
    source: "whoHero",
    keys: ["ctaEyebrow", "ctaTitle", "ctaBody", "ctaPrimaryLabel", "ctaSecondaryLabel"],
  },
  {
    id: "photos",
    label: "Photos of this page",
    appearsAs: "the banner background and the two photos next to the Identity and What we do blocks.",
    source: "what",
    keys: ["images", "heroImageAlt", "identityImageAlt", "identityImageCaption", "workImageAlt", "workImageCaption"],
  },
];

/** The field definitions of one merged block. */
export function mergedBlockFields(block: MergedBlock): FieldDef[] {
  const schema = SECTION_SCHEMAS[MERGED_SOURCES[block.source].schema];
  return block.keys.map((key) => {
    const found = (schema.fields as readonly FieldDef[]).find((item) => item.key === key);
    if (!found) throw new Error(`content-schema: merged block ${block.id} lists unknown field "${key}"`);
    return found;
  });
}

/** Public address of a page, or null when the address does not show the page itself. */
export function publicPathFor(locale: "en" | "ar", slug: string): { path: string; note?: string } {
  if (slug === MERGED_PAGE_SLUG) return { path: `/${locale}/who-we-are` };
  if ((MERGED_INTO_WHO_WE_ARE as readonly string[]).includes(slug)) {
    return { path: `/${locale}/who-we-are`, note: slug === "what-we-do" ? "Shown inside Who we are" : "Opens Who we are" };
  }
  if (slug === "join-us") return { path: `/${locale}/join-us`, note: "Texts are in Site texts" };
  return { path: `/${locale}/${slug}` };
}

/** The link list of a footer column (Admin > Footer). */
export const FOOTER_LINKS_FIELD: FieldDef = {
  key: "links",
  label: "Footer links",
  kind: "list",
  itemLabel: "Link",
  default: [],
  help: "When this list is empty the footer shows the main navigation links.",
  itemFields: [
    { key: "label", label: "Text", kind: "text", default: "" },
    { key: "href", label: "Link (for example /en/photo-gallery or https://...)", kind: "text", default: "" },
  ],
};
