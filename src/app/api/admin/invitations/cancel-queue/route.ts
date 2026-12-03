import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { cancelQueue } from "@/lib/invite-pc";
import { rateLimit } from "@/lib/rate-limit";

/**
 * POST { eventId }
 * PC sender: takes the messages of the event that are still waiting (QUEUED)
 * out of the queue, back to READY. A message the PC already picked up is not
 * stopped. Nothing is sent and nothing is deleted.
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:send:${email}`, 60, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req, 2_000);
    const eventId = idParam(typeof body.eventId === "string" ? body.eventId : "");
    const result = await cancelQueue(prisma, eventId);
    await logAudit(prisma, { action: "CANCEL_QUEUE", entity: "InviteMessage", metadata: { email, eventId, cancelled: result.cancelled } });
    return result;
  });
}
