import { ApiError } from "@/lib/api-helpers";
import { parseLanguage, str } from "@/lib/invite-api";
import { BUILTIN_IMSHI, BUILTIN_STREET, builtinCardImage, isDriveFileId, normalizeCardConfig, serializeCardConfig } from "@/lib/invite-card-config";
import { driveIdFromUrl, validateMediaUrl } from "@/lib/invite-media";

/** Explicit field picking for InviteTemplate. The image fields can only be set through these rules. */
export function pickTemplateData(body: Record<string, unknown>, mode: "create" | "update") {
  const create = mode === "create";
  const data: {
    name?: string;
    language?: "EN" | "AR";
    body?: string;
    mediaUrl?: string;
    mediaDriveId?: string;
    mediaName?: string;
    mediaMimeType?: string;
    cardEnabled?: boolean;
    cardImageUrl?: string;
    cardConfig?: string;
  } = {};
  let isActive: boolean | undefined;

  const name = str(body, "name", { max: 100, required: create, label: "Name" });
  if (name !== undefined) {
    if (!name) throw new ApiError(400, "Name is required");
    data.name = name;
  }
  if ("language" in body) data.language = parseLanguage(body.language);
  else if (create) throw new ApiError(400, "Language is required");
  const text = str(body, "body", { max: 2000, required: create, label: "Message" });
  if (text !== undefined) {
    if (!text) throw new ApiError(400, "Message is required");
    data.body = text;
  }
  if ("mediaUrl" in body) {
    const raw = typeof body.mediaUrl === "string" ? body.mediaUrl.trim() : null;
    if (raw === null) throw new ApiError(400, "Image URL must be text");
    try {
      const url = validateMediaUrl(raw);
      data.mediaUrl = url;
      data.mediaDriveId = driveIdFromUrl(url);
      // A pasted URL replaces any uploaded file reference.
      data.mediaName = "";
      data.mediaMimeType = "";
    } catch (err) {
      throw new ApiError(400, err instanceof Error ? err.message : "Image URL is not valid");
    }
  }
  if ("cardEnabled" in body) {
    if (typeof body.cardEnabled !== "boolean") throw new ApiError(400, "cardEnabled must be true or false");
    data.cardEnabled = body.cardEnabled;
  }
  if ("cardImageUrl" in body) data.cardImageUrl = parseCardImageSource(body.cardImageUrl);
  if ("cardConfig" in body) {
    const raw = body.cardConfig;
    if (raw !== null && (typeof raw !== "object" || Array.isArray(raw))) throw new ApiError(400, "cardConfig must be an object");
    // Clamped and normalized: whatever the browser sends, only a valid layout is stored.
    data.cardConfig = raw === null ? "" : serializeCardConfig(normalizeCardConfig(raw));
  }
  if ("isActive" in body) {
    if (typeof body.isActive !== "boolean") throw new ApiError(400, "isActive must be true or false");
    isActive = body.isActive;
  }
  if (!create && Object.keys(data).length === 0 && isActive === undefined) throw new ApiError(400, "Nothing to update");
  return { data, isActive };
}

/** '' or builtin:street (street card), builtin:imshi (poster), a bare Google Drive file id, or an https image URL. */
export function parseCardImageSource(value: unknown): string {
  if (typeof value !== "string") throw new ApiError(400, "Card image must be text");
  const v = value.trim();
  if (!v) return "";
  const builtin = builtinCardImage(v);
  if (builtin) return builtin === "imshi" ? BUILTIN_IMSHI : BUILTIN_STREET;
  if (isDriveFileId(v)) return v;
  try {
    const url = validateMediaUrl(v);
    return driveIdFromUrl(url) || url;
  } catch (err) {
    throw new ApiError(400, err instanceof Error ? err.message : "Card image URL is not valid");
  }
}
