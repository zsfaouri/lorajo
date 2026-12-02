import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { CardRenderError, cardFileName, renderInviteCard } from "@/lib/invite-card";
import { cardSourceFor } from "@/lib/invite-card-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ id: string; inviteeId: string }> };

/** Admin download of one guest's personalised card as a PNG attachment named after the guest. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const p = await params;
  return inviteAdmin(async ({ prisma }) => {
    const eventId = idParam(p.id);
    const inviteeId = idParam(p.inviteeId);
    const invitee = await prisma.invitee.findFirst({ where: { id: inviteeId, eventId }, select: { name: true, language: true } });
    if (!invitee) throw new ApiError(404, "Not found");
    const source = await cardSourceFor(prisma, invitee.language);
    if (!source) throw new ApiError(404, "No template has the personalised card switched on");
    try {
      const card = await renderInviteCard({ imageSource: source.imageSource, name: invitee.name, language: invitee.language, config: source.config, format: "png" });
      const file = cardFileName(invitee.name, "png");
      return new Response(new Uint8Array(card.bytes), {
        headers: {
          "Content-Type": card.mimeType,
          "Content-Length": String(card.bytes.length),
          "Content-Disposition": `attachment; filename="${file.ascii}"; filename*=UTF-8''${file.utf8}`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'",
        },
      });
    } catch (err) {
      if (err instanceof CardRenderError) throw new ApiError(503, err.message);
      console.error("Card download failed:", err instanceof Error ? err.name : "unknown");
      throw new ApiError(502, "The card image could not be loaded");
    }
  });
}
