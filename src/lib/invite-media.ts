import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { DRIVE_EVENTS_FOLDER_ID } from "@/lib/drive-folders";
import { downloadGoogleDriveFile, uploadToGoogleDrive } from "@/lib/google-drive";

/**
 * Template images. They are never stored in the database: an uploaded image is
 * written to the Google Drive events folder (the existing service account has
 * write scope) and only its id is kept. As an alternative the admin can paste
 * an https image URL (for example "Copy URL" from the Media tab).
 * WhatsApp accepts JPEG and PNG images, so only those are allowed.
 */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export type TemplateMediaRef = { mediaUrl: string; mediaDriveId: string; mediaName: string; mediaMimeType: string };
export type LoadedMedia = { bytes: Buffer; mimeType: string; name: string; url: string };

export function sniffImageType(bytes: Uint8Array): "image/jpeg" | "image/png" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "image/png";
  }
  return null;
}

/** Extracts a Drive file id from the usual Drive URL shapes. */
export function driveIdFromUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "";
  }
  if (u.hostname !== "drive.google.com") return "";
  const m = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,100})/);
  if (m) return m[1];
  const id = u.searchParams.get("id") ?? "";
  return /^[A-Za-z0-9_-]{10,100}$/.test(id) ? id : "";
}

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::1" || x === "::" || x.startsWith("fe80") || x.startsWith("fc") || x.startsWith("fd")) return true;
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  return true;
}

/** URL.hostname keeps the brackets of IPv6 literals ("[::1]"). */
function bareHost(hostname: string) {
  return hostname.replace(/^\[|\]$/g, "");
}

/** Shape check only (no network). */
export function validateMediaUrl(raw: string): string {
  if (!raw) return "";
  if (raw.length > 500) throw new Error("Image URL is too long");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("Image URL is not valid");
  }
  if (u.protocol !== "https:") throw new Error("Image URL must start with https://");
  if (u.username || u.password) throw new Error("Image URL must not contain credentials");
  const host = bareHost(u.hostname);
  if (host === "localhost" || host.endsWith(".internal") || host.endsWith(".local")) throw new Error("Image URL is not allowed");
  if (isIP(host) && isPrivateAddress(host)) throw new Error("Image URL is not allowed");
  return u.toString();
}

async function assertPublicHost(rawHostname: string) {
  const hostname = bareHost(rawHostname);
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error("Image host is not allowed");
    return;
  }
  const addrs = await lookup(hostname, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("Image host is not allowed");
}

async function fetchImage(url: string): Promise<Buffer> {
  let current = validateMediaUrl(url);
  for (let hop = 0; hop <= 3; hop++) {
    await assertPublicHost(new URL(current).hostname);
    const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("Image download failed");
      current = validateMediaUrl(new URL(loc, current).toString());
      continue;
    }
    if (!res.ok) throw new Error("Image download failed");
    const reader = res.body?.getReader();
    if (!reader) throw new Error("Image download failed");
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error("Image is too large");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }
  throw new Error("Too many redirects");
}

/** Loads the template image bytes (Drive first, then the pasted URL). Returns null when the template has no image. */
export async function loadTemplateMedia(t: TemplateMediaRef): Promise<LoadedMedia | null> {
  const driveId = t.mediaDriveId || driveIdFromUrl(t.mediaUrl);
  let bytes: Buffer | null = null;
  if (driveId) {
    bytes = await downloadGoogleDriveFile(driveId, MAX_IMAGE_BYTES);
    if (!bytes && t.mediaUrl && !driveIdFromUrl(t.mediaUrl)) bytes = await fetchImage(t.mediaUrl);
    if (!bytes) throw new Error("Google Drive is not configured, cannot read the template image");
  } else if (t.mediaUrl) {
    bytes = await fetchImage(t.mediaUrl);
  } else {
    return null;
  }
  const mimeType = sniffImageType(bytes);
  if (!mimeType) throw new Error("The template image must be a JPEG or PNG file");
  return { bytes, mimeType, name: t.mediaName || (mimeType === "image/png" ? "invitation.png" : "invitation.jpg"), url: t.mediaUrl };
}

/** Uploads a validated image to Google Drive and returns the reference to store. */
export async function uploadTemplateImage(bytes: Buffer, originalName: string): Promise<TemplateMediaRef> {
  if (bytes.length === 0) throw new Error("The file is empty");
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error("Image must be 3 MB or smaller");
  const mimeType = sniffImageType(bytes);
  if (!mimeType) throw new Error("Only JPEG and PNG images can be sent on WhatsApp");
  const ext = mimeType === "image/png" ? "png" : "jpg";
  const safe = originalName.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "invitation";
  const fileName = `invite-${safe}-${Date.now()}.${ext}`;
  const uploaded = await uploadToGoogleDrive({ fileName, mimeType, bytes, folderId: process.env.INVITE_DRIVE_FOLDER_ID || DRIVE_EVENTS_FOLDER_ID });
  if (!uploaded) throw new Error("DRIVE_NOT_CONFIGURED");
  return { mediaUrl: uploaded.url, mediaDriveId: uploaded.id, mediaName: fileName, mediaMimeType: mimeType };
}
