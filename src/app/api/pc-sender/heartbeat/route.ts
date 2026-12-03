import { parseHeartbeat, recordHeartbeat } from "@/lib/invite-pc";
import { pcAgentRoute } from "@/lib/invite-pc-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { state: starting|qr|ready|disconnected, phone?, name?, version }
 * The PC sender says it is alive (every 10 seconds). Answers how many messages
 * wait in the queue and whether "WhatsApp from this PC" is the selected way of
 * sending.
 */
export async function POST(request: Request) {
  return pcAgentRoute(request, async ({ prisma, body, settings }) => {
    const { queued } = await recordHeartbeat(prisma, parseHeartbeat(body));
    return { ok: true, queued, active: settings.provider === "pc" };
  });
}
