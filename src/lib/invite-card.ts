import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  BUILTIN_IMAGE_FILES,
  CARD_LIMITS,
  builtinCardImage,
  cardLayoutFor,
  isDriveFileId,
  layoutName,
  normalizeCardConfig,
  prefixFor,
  type CardConfig,
  type CardFont,
  type CardLayout,
} from "@/lib/invite-card-config";
import { CARD_COPY, cardEventText, cleanCardText, hasArabic, isolateNumbers, wrapText, type EventCardText } from "@/lib/invite-card-text";
import { driveIdFromUrl, loadTemplateMedia } from "@/lib/invite-media";
import type { LanguageValue } from "@/lib/invite-types";

/**
 * Server-side renderer for personalised invitation cards, @napi-rs/canvas
 * (Skia). Skia shapes Arabic itself (joined letters, right-to-left order,
 * marks); no pre-shaping library is needed.
 *
 * Two layouts:
 *  - "full" (the street photo and any custom image): the LORA logo and the
 *    event title over the sky, the guest's name in the middle, and the date,
 *    time, location and details over a dark gradient on the road, with the
 *    association's name as a footer. Right-to-left for Arabic guests.
 *  - "name" (the Imshi ta nimshi poster): the old layout, prefix line and
 *    name only, positioned by the template's CardConfig.
 *
 * Fonts and the built-in images are read with literal paths under
 * process.cwd(); next.config.ts lists them in outputFileTracingIncludes so the
 * serverless functions that render cards carry them.
 */
export const FONT_DIR = path.join(process.cwd(), "src", "lib", "invite-card-fonts");
export const BUILTIN_IMAGE_DIR = path.join(process.cwd(), "public", "invitations");
export const LOGO_PATH = path.join(process.cwd(), "public", "lora", "brand", "lora-logo.png");
/** Kept for callers of the previous version: the poster's path. */
export const BUILTIN_CARD_IMAGE_PATH = path.join(BUILTIN_IMAGE_DIR, BUILTIN_IMAGE_FILES.imshi);

/** Width of every rendered card; the height follows the background's ratio. */
export const CARD_WIDTH = 1080;
export const CARD_JPEG_QUALITY = 85;

const FONT_FILES: Record<string, string> = {
  LoraKufi: "NotoKufiArabic-Bold.ttf",
  LoraNaskh: "NotoNaskhArabic-Bold.ttf",
  LoraNaskhRegular: "NotoNaskhArabic-Regular.ttf",
  LoraSans: "NotoSans-Bold.ttf",
  LoraSansRegular: "NotoSans-Regular.ttf",
};

/** Family lists with a fallback so Latin names in an Arabic font (and the reverse) still render. */
const FAMILY: Record<CardFont, string> = {
  kufi: "LoraKufi, LoraSans",
  naskh: "LoraNaskh, LoraSans",
  sans: "LoraSans, LoraKufi",
};
const HEADING: Record<LanguageValue, string> = { AR: "LoraKufi, LoraSans", EN: "LoraSans, LoraKufi" };
const BODY: Record<LanguageValue, string> = { AR: "LoraNaskhRegular, LoraSansRegular", EN: "LoraSansRegular, LoraNaskhRegular" };

type CanvasModule = typeof import("@napi-rs/canvas");
type Ctx = import("@napi-rs/canvas").SKRSContext2D;

let canvasModule: Promise<CanvasModule | null> | null = null;

/** Loads the native module once. Resolves null when the binary is not available on this platform. */
export function loadCanvas(): Promise<CanvasModule | null> {
  if (!canvasModule) {
    canvasModule = import("@napi-rs/canvas")
      .then((mod) => {
        for (const [family, file] of Object.entries(FONT_FILES)) {
          if (!mod.GlobalFonts.has(family)) mod.GlobalFonts.registerFromPath(path.join(FONT_DIR, file), family);
        }
        return mod;
      })
      .catch((err: unknown) => {
        console.error("Invite card renderer unavailable:", err instanceof Error ? err.message : "unknown");
        return null;
      });
  }
  return canvasModule;
}

export class CardRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardRenderError";
  }
}

/* ----------------------------- base image ----------------------------- */

type Loaded = { image: import("@napi-rs/canvas").Image; at: number };
const IMAGE_TTL_MS = 10 * 60_000;
const imageCache = new Map<string, Loaded>();

/** Bytes of the card background: '' or builtin:street, builtin:imshi, otherwise an https URL or a Drive file id. */
export async function loadCardImageBytes(source: string): Promise<Buffer> {
  const src = source.trim();
  const builtin = builtinCardImage(src);
  if (builtin) return readFile(path.join(BUILTIN_IMAGE_DIR, BUILTIN_IMAGE_FILES[builtin]));
  const driveId = isDriveFileId(src) ? src : driveIdFromUrl(src);
  const loaded = await loadTemplateMedia({ mediaUrl: driveId && isDriveFileId(src) ? "" : src, mediaDriveId: driveId, mediaName: "", mediaMimeType: "" });
  if (!loaded) throw new CardRenderError("The card image is not available");
  return loaded.bytes;
}

async function cached(mod: CanvasModule, key: string, load: () => Promise<Buffer>) {
  const hit = imageCache.get(key);
  if (hit && Date.now() - hit.at < IMAGE_TTL_MS) return hit.image;
  const image = await mod.loadImage(await load());
  if (imageCache.size >= 8) imageCache.delete(imageCache.keys().next().value as string);
  imageCache.set(key, { image, at: Date.now() });
  return image;
}

function baseImage(mod: CanvasModule, source: string) {
  const builtin = builtinCardImage(source);
  return cached(mod, builtin ? `builtin:${builtin}` : source.trim(), () => loadCardImageBytes(source));
}

async function logoImage(mod: CanvasModule) {
  try {
    return await cached(mod, "logo", () => readFile(LOGO_PATH));
  } catch {
    return null; // a missing logo must never break a card
  }
}

/* ------------------------------- render ------------------------------- */

export type RenderCardInput = {
  /** '' or builtin:street for the street card, builtin:imshi for the poster, else an https URL or a Google Drive file id. */
  imageSource?: string;
  name: string;
  language: LanguageValue;
  config?: Partial<CardConfig> | null;
  /** Event wording for the full layout. Optional for the name-only layout. */
  event?: EventCardText | null;
  format?: "png" | "jpeg";
};

export type RenderedCard = { bytes: Buffer; mimeType: "image/png" | "image/jpeg"; width: number; height: number; nameSizePx: number; layout: CardLayout };

const MAX_NAME_CHARS = 80;

function cleanName(name: string): string {
  return cleanCardText(name, MAX_NAME_CHARS);
}

export async function renderInviteCard(input: RenderCardInput): Promise<RenderedCard> {
  const mod = await loadCanvas();
  if (!mod) throw new CardRenderError("The card renderer is not available on this server");
  const config = normalizeCardConfig(input.config ?? undefined);
  const source = input.imageSource ?? "";
  const layout = cardLayoutFor(source);
  const name = cleanName(input.name) || CARD_COPY[input.language].guest;

  const image = await baseImage(mod, source);
  const W = CARD_WIDTH;
  const H = Math.max(200, Math.round((W * image.height) / Math.max(1, image.width)));
  const canvas = mod.createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, W, H);

  const namePx =
    layout === "name"
      ? drawNameOnly(ctx, { W, H, name, language: input.language, config })
      : drawFull(ctx, { W, H, name, language: input.language, config, event: input.event ?? null, logo: config.showLogo ? await logoImage(mod) : null });

  const format = input.format ?? "png";
  const bytes = format === "jpeg" ? await canvas.encode("jpeg", CARD_JPEG_QUALITY) : await canvas.encode("png");
  return { bytes, mimeType: format === "jpeg" ? "image/jpeg" : "image/png", width: W, height: H, nameSizePx: namePx, layout };
}

/* ------------------------- name-only (poster) ------------------------- */

function shadow(ctx: Ctx, on: boolean, px: number) {
  if (!on) {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    return;
  }
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = Math.max(4, px * 0.22);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(1, px * 0.05);
}

function drawNameOnly(ctx: Ctx, a: { W: number; H: number; name: string; language: LanguageValue; config: CardConfig }): number {
  const { W, H, name, config } = a;
  const prefix = prefixFor(config, a.language);
  const family = FAMILY[config.font];
  const rtl = hasArabic(name + prefix);
  const maxWidth = (W * CARD_LIMITS.maxNameWidthPct) / 100;
  const measure = (text: string, size: number) => {
    ctx.font = `bold ${size}px ${family}`;
    return ctx.measureText(text).width;
  };
  const layout = layoutName(name, measure, (W * config.nameSize) / 100, maxWidth, (W * CARD_LIMITS.minNameSize) / 100);
  const namePx = layout.size;
  const prefixPx = prefix ? Math.min((W * config.prefixSize) / 100, namePx * 0.9) : 0;

  // Vertical layout around config.y (block centre). Line boxes are generous for Arabic ascenders and descenders.
  const prefixLine = prefix ? prefixPx * 1.45 : 0;
  const nameLine = namePx * (layout.lines.length > 1 ? 1.3 : 1.45);
  const top = (H * config.y) / 100 - (prefixLine + nameLine * layout.lines.length) / 2;
  const x = (W * config.x) / 100;

  ctx.textAlign = config.align;
  ctx.textBaseline = "alphabetic";
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.fillStyle = config.color;
  shadow(ctx, config.shadow, namePx);
  if (prefix) {
    ctx.font = `bold ${prefixPx}px ${family}`;
    ctx.fillText(prefix, x, top + prefixPx * 1.05);
  }
  ctx.font = `bold ${namePx}px ${family}`;
  layout.lines.forEach((line, i) => ctx.fillText(line, x, top + prefixLine + nameLine * i + namePx * 1.05));
  return namePx;
}

/* ----------------------------- full layout ----------------------------- */

type FullArgs = { W: number; H: number; name: string; language: LanguageValue; config: CardConfig; event: EventCardText | null; logo: import("@napi-rs/canvas").Image | null };

/** Fits one line: shrinks from `start` until the text is narrower than maxWidth (never below min). */
function fitLine(ctx: Ctx, text: string, font: (px: number) => string, start: number, min: number, maxWidth: number): number {
  let px = start;
  for (let i = 0; i < 30 && px > min; i++) {
    ctx.font = font(px);
    const w = ctx.measureText(text).width;
    if (w <= maxWidth) return px;
    px = Math.max(min, Math.floor(px * Math.min(0.95, maxWidth / Math.max(w, 1))));
  }
  return px;
}

function drawFull(ctx: Ctx, a: FullArgs): number {
  const { W, H, name, language, config } = a;
  const ar = language === "AR";
  const copy = CARD_COPY[language];
  const ev = a.event ? cardEventText(a.event, language) : { title: "", date: "", time: "", location: "", details: "" };
  const u = W / 100; // one percent of the width
  const margin = 6 * u;
  const textWidth = W - 2 * margin;
  const heading = HEADING[language];
  const body = BODY[language];
  const white = "#ffffff";

  // Gradients: a light veil over the sky for the title, a stronger one over the road for the details.
  const top = ctx.createLinearGradient(0, 0, 0, H * 0.3);
  top.addColorStop(0, "rgba(0, 0, 0, 0.45)");
  top.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.3);
  const bottom = ctx.createLinearGradient(0, H * 0.55, 0, H);
  bottom.addColorStop(0, "rgba(0, 0, 0, 0)");
  bottom.addColorStop(0.35, "rgba(0, 0, 0, 0.42)");
  bottom.addColorStop(1, "rgba(0, 0, 0, 0.62)");
  ctx.fillStyle = bottom;
  ctx.fillRect(0, H * 0.55, W, H * 0.45);
  // A soft band behind the name so it reads over the trees and the buildings.
  const mid = ctx.createLinearGradient(0, H * 0.4, 0, H * 0.6);
  mid.addColorStop(0, "rgba(0, 0, 0, 0)");
  mid.addColorStop(0.5, "rgba(0, 0, 0, 0.34)");
  mid.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = mid;
  ctx.fillRect(0, H * 0.4, W, H * 0.2);

  ctx.textBaseline = "alphabetic";
  ctx.direction = ar ? "rtl" : "ltr";
  ctx.fillStyle = white;

  /* ---- top band: logo, title, rule (within the top 18 to 26 %) ---- */
  let y = 4.6 * u;
  if (a.logo) {
    const d = 10.4 * u;
    const cx = W / 2;
    const cy = y + d / 2;
    ctx.save();
    shadow(ctx, true, d * 0.5);
    ctx.fillStyle = "rgba(10, 14, 20, 0.35)";
    ctx.beginPath();
    ctx.arc(cx, cy, d / 2 + 0.6 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(a.logo, cx - d / 2, cy - d / 2, d, d);
    ctx.restore();
    y = cy + d / 2 + 3.2 * u;
  } else {
    y = 7 * u;
  }

  ctx.textAlign = "center";
  ctx.fillStyle = white;
  if (ev.title) {
    const titleFont = (px: number) => `bold ${px}px ${heading}`;
    let px = 6.2 * u;
    ctx.font = titleFont(px);
    let lines = wrapText(ev.title, (s) => ctx.measureText(s).width, textWidth, 2);
    if (lines.length > 1 || ctx.measureText(ev.title).width > textWidth) {
      // Two lines are a little smaller; a single word that still overflows shrinks.
      px = 5.4 * u;
      ctx.font = titleFont(px);
      lines = wrapText(ev.title, (s) => ctx.measureText(s).width, textWidth, 2);
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if (widest > textWidth) px = fitLine(ctx, lines.reduce((p, c) => (c.length > p.length ? c : p), ""), titleFont, px, 3.4 * u, textWidth);
    }
    ctx.font = titleFont(px);
    shadow(ctx, true, px);
    const lh = px * (ar ? 1.55 : 1.25);
    for (const line of lines) {
      y += px;
      ctx.fillText(line, W / 2, y);
      y += lh - px;
    }
    // Thin rule under the title.
    y += 2.4 * u;
    shadow(ctx, false, 0);
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.fillRect(W / 2 - 11 * u, y, 22 * u, Math.max(2, 0.22 * u));
    ctx.fillStyle = white;
  }

  /* ---- middle: prefix and name, centred ---- */
  const prefix = prefixFor(config, language);
  const nameFamily = ar || hasArabic(name) ? FAMILY.kufi : FAMILY.sans;
  const measure = (text: string, size: number) => {
    ctx.font = `bold ${size}px ${nameFamily}`;
    return ctx.measureText(text).width;
  };
  const nameLayout = layoutName(name, measure, 7.4 * u, textWidth, 3 * u);
  const namePx = nameLayout.size;
  const prefixPx = 3.4 * u;
  const prefixLine = prefix ? prefixPx * 1.75 : 0;
  const nameLine = namePx * (nameLayout.lines.length > 1 ? 1.35 : 1.45);
  const blockH = prefixLine + nameLine * nameLayout.lines.length;
  let ny = H * 0.5 - blockH / 2;
  if (prefix) {
    ctx.font = `normal ${prefixPx}px ${body}`;
    ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    shadow(ctx, true, prefixPx);
    ctx.fillText(prefix, W / 2, ny + prefixPx * 1.1);
    ny += prefixLine;
    ctx.fillStyle = white;
  }
  ctx.font = `bold ${namePx}px ${nameFamily}`;
  shadow(ctx, true, namePx);
  nameLayout.lines.forEach((line, i) => ctx.fillText(line, W / 2, ny + nameLine * i + namePx * 1.08));

  /* ---- bottom: footer first (fixed), then the detail rows stacked above it ---- */
  const footerPx = 2.5 * u;
  const footerY = H - 4.2 * u;
  ctx.font = `bold ${footerPx}px ${heading}`;
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  shadow(ctx, true, footerPx);
  ctx.fillText(copy.footer, W / 2, footerY);
  shadow(ctx, false, 0);
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.fillRect(margin, footerY - footerPx * 1.45 - 2.2 * u, textWidth, Math.max(1, 0.12 * u));

  if (config.showDetails) {
    const rows: { icon: IconKind; lines: string[]; px: number }[] = [];
    const bodyPx = 3.2 * u;
    const iconSize = 3.6 * u;
    const gap = 2.2 * u;
    const rowWidth = textWidth - iconSize - gap;
    const push = (icon: IconKind, text: string, maxLines: number, px = bodyPx) => {
      if (!text) return;
      ctx.font = `normal ${px}px ${body}`;
      rows.push({ icon, lines: wrapText(isolateNumbers(text, ar), (s) => ctx.measureText(s).width, rowWidth, maxLines), px });
    };
    push("calendar", ev.date, 1);
    push("clock", ev.time, 1);
    push("pin", ev.location, 2);
    push("info", ev.details, 2, bodyPx * 0.92);

    const lineH = (px: number) => px * (ar ? 1.7 : 1.45);
    const rowGap = 2.1 * u;
    const total = rows.reduce((s, r) => s + r.lines.length * lineH(r.px), 0) + rowGap * Math.max(0, rows.length - 1);
    const bottomLimit = footerY - footerPx * 1.45 - 2.2 * u - 3.4 * u;
    let ry = bottomLimit - total;
    // Never climb into the name block.
    const nameBottom = ny + nameLine * nameLayout.lines.length + 2 * u;
    if (ry < nameBottom) ry = nameBottom;

    const textX = ar ? W - margin - iconSize - gap : margin + iconSize + gap;
    const iconX = ar ? W - margin - iconSize : margin;
    ctx.textAlign = ar ? "right" : "left";
    for (const row of rows) {
      const lh = lineH(row.px);
      const firstBaseline = ry + row.px * 1.05;
      drawIcon(ctx, row.icon, iconX, ry + (lh - iconSize) / 2 + (ar ? 0.15 * u : 0), iconSize);
      ctx.font = `normal ${row.px}px ${body}`;
      ctx.fillStyle = white;
      shadow(ctx, true, row.px);
      row.lines.forEach((line, i) => ctx.fillText(line, textX, firstBaseline + lh * i));
      shadow(ctx, false, 0);
      ry += row.lines.length * lh + rowGap;
    }
  }
  return namePx;
}

/* -------------------------------- icons -------------------------------- */

type IconKind = "calendar" | "clock" | "pin" | "info";

/** Simple white line icons drawn as vectors, no icon font needed. (x, y) is the top-left corner, s the size. */
function drawIcon(ctx: Ctx, kind: IconKind, x: number, y: number, s: number) {
  ctx.save();
  shadow(ctx, true, s * 0.5);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.lineWidth = Math.max(2, s * 0.085);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const r = s * 0.12;
  switch (kind) {
    case "calendar": {
      const top = y + s * 0.14;
      roundRect(ctx, x + s * 0.06, top, s * 0.88, s * 0.8, r);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + s * 0.06, top + s * 0.24);
      ctx.lineTo(x + s * 0.94, top + s * 0.24);
      ctx.stroke();
      for (const px of [0.3, 0.7]) {
        ctx.beginPath();
        ctx.moveTo(x + s * px, y + s * 0.02);
        ctx.lineTo(x + s * px, top + s * 0.1);
        ctx.stroke();
      }
      for (const [cx, cy] of [
        [0.3, 0.57],
        [0.5, 0.57],
        [0.7, 0.57],
        [0.3, 0.77],
        [0.5, 0.77],
      ]) {
        ctx.beginPath();
        ctx.arc(x + s * cx, y + s * cy, s * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "clock": {
      const cx = x + s / 2;
      const cy = y + s / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.44, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.27);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + s * 0.2, cy + s * 0.12);
      ctx.stroke();
      break;
    }
    case "pin": {
      const cx = x + s / 2;
      ctx.beginPath();
      ctx.arc(cx, y + s * 0.38, s * 0.3, Math.PI * 0.85, Math.PI * 0.15, false);
      ctx.lineTo(cx, y + s * 0.98);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, y + s * 0.38, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "info": {
      const cx = x + s / 2;
      const cy = y + s / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.44, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.2, s * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.05);
      ctx.lineTo(cx, cy + s * 0.24);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** File name for a downloaded card: the guest name, made safe for Content-Disposition. */
export function cardFileName(name: string, ext: "png" | "jpg" = "png"): { ascii: string; utf8: string } {
  const clean = cleanName(name).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "invitation";
  const ascii = clean.replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim() || "invitation";
  return { ascii: `${ascii}.${ext}`, utf8: encodeURIComponent(`${clean}.${ext}`) };
}
