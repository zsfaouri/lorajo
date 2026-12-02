import type { LanguageValue } from "@/lib/invite-types";

/**
 * Personalised invitation cards: the layout of the guest name on the poster.
 * Pure helpers (no native code) so the admin API and the unit tests can
 * validate and clamp a configuration without loading the renderer.
 *
 * All positions and sizes are percentages of the base image so one
 * configuration works for any poster resolution.
 */
export const CARD_FONTS = ["kufi", "naskh", "sans"] as const;
export type CardFont = (typeof CARD_FONTS)[number];

export const CARD_ALIGNS = ["right", "center", "left"] as const;
export type CardAlign = (typeof CARD_ALIGNS)[number];

export type CardConfig = {
  /** Full layout only: the LORA logo at the top of the card. */
  showLogo: boolean;
  /** Full layout only: the date, time, location and details rows over the road. */
  showDetails: boolean;
  /** Name-only layout (Imshi poster): horizontal anchor, percent of the image width (0..100). */
  x: number;
  /** Vertical centre of the text block, percent of the image height (0..100). */
  y: number;
  align: CardAlign;
  /** Name font size, percent of the image width. */
  nameSize: number;
  /** Prefix font size, percent of the image width. */
  prefixSize: number;
  /** Small line above the name. Empty hides the line. */
  prefixAr: string;
  prefixEn: string;
  /** #rrggbb */
  color: string;
  shadow: boolean;
  font: CardFont;
};

export const CARD_LIMITS = {
  x: { min: 0, max: 100 },
  y: { min: 0, max: 100 },
  nameSize: { min: 1.5, max: 15 },
  prefixSize: { min: 0.8, max: 10 },
  prefixMax: 80,
  /** A name never grows wider than this share of the image width; longer names shrink. */
  maxNameWidthPct: 70,
  /** Smallest size the shrink step may reach, percent of the image width. */
  minNameSize: 2,
} as const;

/** The empty area of the LORA poster between the subtitle and the schedule, right-aligned like the poster text. */
export const DEFAULT_CARD_CONFIG: CardConfig = {
  showLogo: true,
  showDetails: true,
  x: 80,
  y: 28,
  align: "right",
  nameSize: 6,
  prefixSize: 3.2,
  prefixAr: "دعوة خاصة إلى",
  prefixEn: "A personal invitation for",
  color: "#ffffff",
  shadow: true,
  font: "kufi",
};

/**
 * Built-in card backgrounds shipped with the app (in /public/invitations and
 * traced into the card routes). Stored values:
 *   ''              the default, which is the street card (full layout)
 *   builtin:street  the Jabal Al-Luweibdeh street photo, full layout (title,
 *                   name, date, time, location, details, footer)
 *   builtin:imshi   the "Imshi ta nimshi" poster, name-only layout (the poster
 *                   already carries the event text)
 *   anything else   an https image URL or a Google Drive file id, full layout
 */
export const BUILTIN_STREET = "builtin:street";
export const BUILTIN_IMSHI = "builtin:imshi";
/** Legacy value of the poster (its public path); treated as builtin:imshi. */
export const BUILTIN_CARD_IMAGE = "/invitations/imshi-ta-nimshi.jpg";
export type BuiltinCardImage = "street" | "imshi";
export const BUILTIN_IMAGE_FILES: Record<BuiltinCardImage, string> = { street: "luweibdeh-street.jpg", imshi: "imshi-ta-nimshi.jpg" };

/** Which built-in image a stored source refers to, or null for a URL / Drive id. */
export function builtinCardImage(source: string | null | undefined): BuiltinCardImage | null {
  const v = (source ?? "").trim();
  if (!v || v === BUILTIN_STREET) return "street";
  if (v === BUILTIN_IMSHI || v === BUILTIN_CARD_IMAGE) return "imshi";
  return null;
}

export function isBuiltinCardSource(source: string): boolean {
  return builtinCardImage(source) !== null;
}

/**
 * The image a guest's card is drawn on: the event's own choice wins, else the
 * template's; '' on both means the street card.
 */
export function resolveCardImage(eventCardImage: string | null | undefined, templateImage: string | null | undefined): string {
  const e = (eventCardImage ?? "").trim();
  if (e) return e;
  return (templateImage ?? "").trim();
}

export type CardLayout = "full" | "name";

/** The poster keeps its old name-only layout; every other background gets the full layout. */
export function cardLayoutFor(source: string | null | undefined): CardLayout {
  return builtinCardImage(source) === "imshi" ? "name" : "full";
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
}

function text(v: unknown, fallback: string): string {
  if (typeof v !== "string") return fallback;
  return v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, CARD_LIMITS.prefixMax);
}

/**
 * Turns anything (a parsed JSON object, a request body, null) into a complete,
 * clamped configuration. Unknown keys are dropped, bad values fall back to the
 * default, numbers are clamped to their limits.
 */
export function normalizeCardConfig(input: unknown): CardConfig {
  const o = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const d = DEFAULT_CARD_CONFIG;
  return {
    showLogo: typeof o.showLogo === "boolean" ? o.showLogo : d.showLogo,
    showDetails: typeof o.showDetails === "boolean" ? o.showDetails : d.showDetails,
    x: num(o.x, d.x, CARD_LIMITS.x.min, CARD_LIMITS.x.max),
    y: num(o.y, d.y, CARD_LIMITS.y.min, CARD_LIMITS.y.max),
    align: (CARD_ALIGNS as readonly string[]).includes(o.align as string) ? (o.align as CardAlign) : d.align,
    nameSize: num(o.nameSize, d.nameSize, CARD_LIMITS.nameSize.min, CARD_LIMITS.nameSize.max),
    prefixSize: num(o.prefixSize, d.prefixSize, CARD_LIMITS.prefixSize.min, CARD_LIMITS.prefixSize.max),
    prefixAr: "prefixAr" in o ? text(o.prefixAr, "") : d.prefixAr,
    prefixEn: "prefixEn" in o ? text(o.prefixEn, "") : d.prefixEn,
    color: typeof o.color === "string" && COLOR_RE.test(o.color.trim()) ? o.color.trim().toLowerCase() : d.color,
    shadow: typeof o.shadow === "boolean" ? o.shadow : d.shadow,
    font: (CARD_FONTS as readonly string[]).includes(o.font as string) ? (o.font as CardFont) : d.font,
  };
}

/** Parses the JSON stored in InviteTemplate.cardConfig ('' or invalid JSON gives the defaults). */
export function parseCardConfig(stored: string | null | undefined): CardConfig {
  if (!stored) return { ...DEFAULT_CARD_CONFIG };
  try {
    return normalizeCardConfig(JSON.parse(stored));
  } catch {
    return { ...DEFAULT_CARD_CONFIG };
  }
}

/** Compact JSON for the database (always a normalized object). */
export function serializeCardConfig(config: CardConfig): string {
  return JSON.stringify(normalizeCardConfig(config));
}

export function prefixFor(config: CardConfig, language: LanguageValue): string {
  return language === "AR" ? config.prefixAr : config.prefixEn;
}

/**
 * Shrinks a font size until the measured text fits in maxWidth. `measure`
 * returns the text width at a given size. Stops at minSize. Pure, so the
 * shrink rule is testable without the native renderer.
 */
export function fitFontSize(measure: (size: number) => number, startSize: number, maxWidth: number, minSize: number): number {
  let size = startSize;
  for (let i = 0; i < 40 && size > minSize; i++) {
    const width = measure(size);
    if (width <= maxWidth) return size;
    // Proportional step gets close in one go; the loop then settles.
    const next = Math.floor(size * Math.min(0.96, maxWidth / Math.max(width, 1)) * 10) / 10;
    size = Math.max(minSize, next);
  }
  return size;
}

/** A bare Google Drive file id (the admin may paste one instead of a URL). */
export function isDriveFileId(v: string): boolean {
  return /^[A-Za-z0-9_-]{10,100}$/.test(v);
}

export type NameLayout = { lines: string[]; size: number };

/**
 * Chooses the name layout: one line at the requested size, shrunk when it is
 * too wide. When shrinking would make a multi-word name much smaller than
 * requested, the name is split into two balanced lines instead, if that keeps
 * it clearly larger. `measure(text, size)` returns the text width.
 */
export function layoutName(name: string, measure: (text: string, size: number) => number, startSize: number, maxWidth: number, minSize: number): NameLayout {
  const single = fitFontSize((s) => measure(name, s), startSize, maxWidth, minSize);
  const words = name.split(" ").filter(Boolean);
  if (words.length < 2 || single >= startSize * 0.72) return { lines: [name], size: single };
  // Balanced split by character count.
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ").length;
    const b = words.slice(i).join(" ").length;
    const diff = Math.abs(a - b);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  const lines = [words.slice(0, best).join(" "), words.slice(best).join(" ")];
  // Two lines take more height, so they start a little smaller than one line would.
  const two = Math.min(...lines.map((l) => fitFontSize((s) => measure(l, s), Math.floor(startSize * 7.5) / 10, maxWidth, minSize)));
  return two > single * 1.25 ? { lines, size: two } : { lines: [name], size: single };
}
