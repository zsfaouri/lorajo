import { parseInbound } from "@/lib/invite-pc";
import { pcAgentRoute } from "@/lib/invite-pc-route";
import { applyInboundReply } from "@/lib/invite-reply";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { phone, text }
 * A private text message the PC's WhatsApp received. Same rules as the other
 * inbound routes: YES / NO in English and Arabic, exact phone match on OPEN
 * events only, a number invited to several open events changes nothing, and
 * nothing is sent back. The text is not stored.
 */
export async function POST(request: Request) {
  return pcAgentRoute(request, async ({ prisma, body }) => {
    const { phone, text } = parseInbound(body);
    const result = await applyInboundReply(prisma, { phone, text, source: "pc" });
    return { ok: true, outcome: result.outcome };
  });
}
