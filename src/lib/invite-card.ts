import { readFile } from "node:fs/promises";
import path from "node:path";

import { BUILTIN_CARD_IMAGE, CARD_LIMITS, isDriveFileId, layoutName, normalizeCardConfig, prefixFor, type CardConfig, type CardFont } from "@/lib/invite-card-config";
import { driveIdFromUrl, loadTemplateMedia } from "@/lib/invite-media";
import type { LanguageValue } from "@/lib/invite-types";

/**
 * Server-side renderer for personalised invitation cards: the poster with the
 * guest's name drawn on it. Uses @napi-rs/canvas (Skia). Skia shapes Arabic
 * itself (joined letters, right-to-left order, marks), verified by rendering
 * real names and inspecting the output; no pre-shaping library is needed.
 *
 * Fonts and the built-in poster are read with literal paths under
 * process.cwd(); next.config.ts lists them in outputFileTracingIncludes so the
 * serverless functions that render cards carry them.
 */
export const FONT_DIR = path.join(process.cwd(), "src", "lib", "invite-card-fonts");
export const BUILTIN_CARD_IMAGE_PATH = path.join(process.cwd(), "public", "invitations", "imshi-ta-nimshi.jpg");

const FONT_FILES: Record<string, string> = {
  LoraKufi: "NotoKufiArabic-Bold.ttf",
  LoraNaskh: "NotoNaskhArabic-Bold.ttf",
  LoraSans: "NotoSans-Bold.ttf",
};

/** Family lists with a fallback so Latin names in an Arabic font (and the reverse) still render. */
const FAMILY: Record<CardFont, string> = {
  kufi: "LoraKufi, LoraSans",
  naskh: "LoraNaskh, LoraSans",
  sans: "LoraSans, LoraKufi",
};

type CanvasModule = typeof import("@napi-rs/canvas");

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

/** Bytes of the card background: '' is the built-in poster, otherwise an https URL or a Drive file id. */
export async function loadCardImageBytes(source: string): Promise<Buffer> {
  const src = source.trim();
  if (!src || src === BUILTIN_CARD_IMAGE) return readFile(BUILTIN_CARD_IMAGE_PATH);
  const driveId = isDriveFileId(src) ? src : driveIdFromUrl(src);
  const loaded = await loadTemplateMedia({ mediaUrl: driveId && isDriveFileId(src) ? "" : src, mediaDriveId: driveId, mediaName: "", mediaMimeType: "" });
  if (!loaded) throw new CardRenderError("The card image is not available");
  return loaded.bytes;
}

async function baseImage(mod: CanvasModule, source: string) {
  const key = source.trim() || BUILTIN_CARD_IMAGE;
  const hit = imageCache.get(key);
  if (hit && Date.now() - hit.at < IMAGE_TTL_MS) return hit.image;
  const bytes = await loadCardImageBytes(source);
  const image = await mod.loadImage(bytes);
  if (imageCache.size >= 6) imageCache.delete(imageCache.keys().next().value as string);
  imageCache.set(key, { image, at: Date.now() });
  return image;
}

/* ------------------------------- render ------------------------------- */

export type RenderCardInput = {
  /** '' for the built-in poster, else an https URL or a Google Drive file id. */
  imageSource?: string;
  name: string;
  language: LanguageValue;
  config?: Partial<CardConfig> | null;
  format?: "png" | "jpeg";
};

export type RenderedCard = { bytes: Buffer; mimeType: "image/png" | "image/jpeg"; width: number; height: number; nameSizePx: number };

const MAX_NAME_CHARS = 80;

function cleanName(name: string): string {
  return name.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_CHARS);
}

export async function renderInviteCard(input: RenderCardInput): Promise<RenderedCard> {
  const mod = await loadCanvas();
  if (!mod) throw new CardRenderError("The card renderer is not available on this server");
  const config = normalizeCardConfig(input.config ?? undefined);
  const name = cleanName(input.name) || (input.language === "AR" ? "ضيفنا العزيز" : "Our guest");
  const prefix = prefixFor(config, input.language);

  const image = await baseImage(mod, input.imageSource ?? "");
  const W = image.width;
  const H = image.height;
  const canvas = mod.createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, W, H);

  const family = FAMILY[config.font];
  const rtl = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/.test(name + prefix);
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
  if (config.shadow) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
    ctx.shadowBlur = Math.max(4, namePx * 0.22);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, namePx * 0.05);
  }
  if (prefix) {
    ctx.font = `bold ${prefixPx}px ${family}`;
    ctx.fillText(prefix, x, top + prefixPx * 1.05);
  }
  ctx.font = `bold ${namePx}px ${family}`;
  layout.lines.forEach((line, i) => ctx.fillText(line, x, top + prefixLine + nameLine * i + namePx * 1.05));

  const format = input.format ?? "png";
  const bytes = format === "jpeg" ? await canvas.encode("jpeg", 90) : await canvas.encode("png");
  return { bytes, mimeType: format === "jpeg" ? "image/jpeg" : "image/png", width: W, height: H, nameSizePx: namePx };
}

/** File name for a downloaded card: the guest name, made safe for Content-Disposition. */
export function cardFileName(name: string, ext: "png" | "jpg" = "png"): { ascii: string; utf8: string } {
  const clean = cleanName(name).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "invitation";
  const ascii = clean.replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim() || "invitation";
  return { ascii: `${ascii}.${ext}`, utf8: encodeURIComponent(`${clean}.${ext}`) };
}
