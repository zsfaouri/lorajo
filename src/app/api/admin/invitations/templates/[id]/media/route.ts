import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { MAX_IMAGE_BYTES, loadTemplateMedia, uploadTemplateImage } from "@/lib/invite-media";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

/** Admin-only preview of the template image (the browser never gets a public Drive link from here). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma }) => {
    const t = await prisma.inviteTemplate.findUnique({ where: { id: idParam(id) }, select: { mediaUrl: true, mediaDriveId: true, mediaName: true, mediaMimeType: true } });
    if (!t || (!t.mediaUrl && !t.mediaDriveId)) throw new ApiError(404, "Not found");
    let media;
    try {
      media = await loadTemplateMedia(t);
    } catch {
      throw new ApiError(502, "The image could not be loaded");
    }
    if (!media) throw new ApiError(404, "Not found");
    return new Response(new Uint8Array(media.bytes), {
      headers: {
        "Content-Type": media.mimeType,
        "Content-Length": String(media.bytes.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  });
}

/** multipart/form-data with a "file" field (JPEG or PNG, up to 3 MB). The image goes to Google Drive, not the database. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:media:${email}`, 20, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const templateId = idParam(id);
    if (Number(req.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES + 100_000) throw new ApiError(413, "Image must be 3 MB or smaller");
    const exists = await prisma.inviteTemplate.findUnique({ where: { id: templateId }, select: { id: true } });
    if (!exists) throw new ApiError(404, "Not found");

    let file: FormDataEntryValue | null;
    try {
      file = (await req.formData()).get("file");
    } catch {
      throw new ApiError(400, "Invalid upload");
    }
    if (!file || typeof file === "string") throw new ApiError(400, "Choose an image file");

    let ref;
    try {
      ref = await uploadTemplateImage(Buffer.from(await file.arrayBuffer()), file.name || "invitation");
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (message === "DRIVE_NOT_CONFIGURED") throw new ApiError(503, "Google Drive is not configured. Paste an image URL instead.");
      if (/JPEG|3 MB|empty/.test(message)) throw new ApiError(400, message);
      console.error("Invite image upload failed:", err instanceof Error ? err.name : "unknown");
      throw new ApiError(502, "The image could not be uploaded to Google Drive");
    }
    const template = await prisma.inviteTemplate.update({ where: { id: templateId }, data: ref });
    await logAudit(prisma, { action: "UPDATE_MEDIA", entity: "InviteTemplate", entityId: templateId, metadata: { email } });
    return template;
  });
}

/** Removes the image from the template (the Drive file is left in place). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const templateId = idParam(id);
    const template = await prisma.inviteTemplate.update({ where: { id: templateId }, data: { mediaUrl: "", mediaDriveId: "", mediaName: "", mediaMimeType: "" } });
    await logAudit(prisma, { action: "REMOVE_MEDIA", entity: "InviteTemplate", entityId: templateId, metadata: { email } });
    return template;
  });
}
