import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { CardRenderError, cardFileName, renderInviteCard } from "@/lib/invite-card";
import { cardSourceFor } from "@/lib/invite-card-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ id: string; inviteeId: string }> };

/** Admin download of one guest's personalised card, PNG by default (?format=jpg for the WhatsApp JPEG), named after the guest. ?inline=1 shows it instead of downloading. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const p = await params;
  return inviteAdmin(async ({ prisma }) => {
    const eventId = idParam(p.id);
    const inviteeId = idParam(p.inviteeId);
    const invitee = await prisma.invitee.findFirst({
      where: { id: inviteeId, eventId },
      select: { name: true, language: true, event: { select: { title: true, titleAr: true, startsAt: true, location: true, locationAr: true, details: true, detailsAr: true, cardImage: true } } },
    });
    if (!invitee) throw new ApiError(404, "Not found");
    const source = await cardSourceFor(prisma, invitee.language, invitee.event);
    const format = _req.nextUrl.searchParams.get("format") === "jpg" ? "jpeg" : "png";
    try {
      const card = await renderInviteCard({ imageSource: source.imageSource, name: invitee.name, language: invitee.language, config: source.config, event: invitee.event, format });
      const file = cardFileName(invitee.name, format === "jpeg" ? "jpg" : "png");
      return new Response(new Uint8Array(card.bytes), {
        headers: {
          "Content-Type": card.mimeType,
          "Content-Length": String(card.bytes.length),
          "Content-Disposition": `${_req.nextUrl.searchParams.get("inline") === "1" ? "inline" : "attachment"}; filename="${file.ascii}"; filename*=UTF-8''${file.utf8}`,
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
