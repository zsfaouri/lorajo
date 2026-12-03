import { ApiError } from "@/lib/api-helpers";
import { claimMessages, parsePullMax } from "@/lib/invite-pc";
import { pcAgentRoute } from "@/lib/invite-pc-route";
import { siteUrl } from "@/lib/seo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { max?: 1..5 }
 * Hands out up to `max` queued messages to this PC, each for 120 seconds:
 * { ok, messages: [{ id, phone, text, cardUrl }] }. cardUrl is the guest's
 * public card (/api/invite-card/<token>) or null when the template has no card.
 * Refused with 409 while another way of sending is selected.
 */
export async function POST(request: Request) {
  return pcAgentRoute(request, async ({ prisma, body, settings }) => {
    if (settings.provider !== "pc") throw new ApiError(409, "WhatsApp from this PC is not the selected way of sending");
    const messages = await claimMessages(prisma, parsePullMax(body), siteUrl());
    return { ok: true, messages };
  });
}
