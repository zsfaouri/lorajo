import { NextRequest } from "next/server";

import { getPrisma } from "@/lib/prisma";
import { CardRenderError, renderInviteCard } from "@/lib/invite-card";
import { cardSourceFor } from "@/lib/invite-card-data";
import { authenticatePcAgent, bearerKey } from "@/lib/invite-pc";
import { isWellFormedToken } from "@/lib/invite-token";
import { rateLimit, requestIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NOT_FOUND_HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

function notFound(status = 404, message = "Not found") {
  return new Response(message, { status, headers: { ...NOT_FOUND_HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * Public personalised card: the design with this guest's name and the event
 * details, as JPEG (what WhatsApp receives). The
 * unguessable per-guest token is the credential (same model as /rsvp/[token]).
 * Unknown, malformed and draft-event tokens all give the same generic 404.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const ip = requestIp(_req);
  // The PC sender downloads one card per message, all from one address. A request that
  // carries a plausible PC key gets its own, larger allowance; the key is checked below
  // and a wrong key falls back to the normal limits.
  const maybeAgent = bearerKey(_req) !== "";
  if (maybeAgent ? !rateLimit(`card:agent:${ip}`, 600, 10 * 60_000) : !rateLimit(`card:ip:${ip}`, 30, 10 * 60_000)) return notFound(429, "Too many requests. Please try again shortly.");

  const { token } = await params;
  if (!isWellFormedToken(token)) return notFound();
  const prisma = getPrisma();
  if (!prisma) return notFound(503, "Service unavailable");

  try {
    const agent = maybeAgent && (await authenticatePcAgent(prisma, _req)) !== null;
    if (maybeAgent && !agent && !rateLimit(`card:ip:${ip}`, 30, 10 * 60_000)) return notFound(429, "Too many requests. Please try again shortly.");
    const invitee = await prisma.invitee.findUnique({
      where: { token },
      select: {
        name: true,
        language: true,
        event: { select: { status: true, title: true, titleAr: true, startsAt: true, location: true, locationAr: true, details: true, detailsAr: true, cardImage: true } },
      },
    });
    if (!invitee || invitee.event.status === "DRAFT") return notFound();
    if (!agent && !rateLimit(`card:tok:${token}`, 20, 10 * 60_000)) return notFound(429, "Too many requests. Please try again shortly.");

    const source = await cardSourceFor(prisma, invitee.language, invitee.event);
    const card = await renderInviteCard({ imageSource: source.imageSource, name: invitee.name, language: invitee.language, config: source.config, event: invitee.event, format: "jpeg" });
    return new Response(new Uint8Array(card.bytes), {
      headers: {
        "Content-Type": card.mimeType,
        "Content-Length": String(card.bytes.length),
        "Cache-Control": "private, max-age=3600",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Content-Disposition": "inline; filename=\"invitation.jpg\"",
      },
    });
  } catch (err) {
    console.error("Invite card error:", err instanceof CardRenderError ? err.message : err instanceof Error ? err.name : "unknown");
    return notFound(503, "The card is not available right now.");
  }
}
