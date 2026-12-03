import { ApiError } from "@/lib/api-helpers";
import { parseReport, recordReport } from "@/lib/invite-pc";
import { pcAgentRoute } from "@/lib/invite-pc-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { id, ok, providerMessageId?, error? }
 * The PC says what happened to a message it claimed: SENT (also marks the
 * guest as sent by WhatsApp) or FAILED with a redacted error. Only a message
 * that is SENDING right now is accepted; anything else gives 409.
 */
export async function POST(request: Request) {
  return pcAgentRoute(request, async ({ prisma, body }) => {
    const report = parseReport(body);
    if (!(await recordReport(prisma, report))) throw new ApiError(409, "This message is not being sent");
    return { ok: true, status: report.ok ? "SENT" : "FAILED" };
  });
}
