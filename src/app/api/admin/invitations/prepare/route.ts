import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, parseIdList, readJsonObject } from "@/lib/invite-api";
import { prepareMessages } from "@/lib/invite-send";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/seo";

/**
 * POST { eventId, inviteeIds?, templateId? }
 * Creates or refreshes the READY message of each guest from the active
 * template of the guest's language (or the chosen template). Messages that are
 * already SENT are left alone. Nothing is sent.
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:prepare:${email}`, 20, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req);
    const eventId = idParam(typeof body.eventId === "string" ? body.eventId : "");
    const inviteeIds = body.inviteeIds === undefined ? undefined : parseIdList(body.inviteeIds, "inviteeIds", 5000);
    const templateId = body.templateId === undefined || body.templateId === null || body.templateId === "" ? undefined : idParam(String(body.templateId));
    const summary = await prepareMessages(prisma, { eventId, inviteeIds, templateId, baseUrl: siteUrl() });
    await logAudit(prisma, { action: "PREPARE_MESSAGES", entity: "InviteMessage", metadata: { email, eventId, ...summary } });
    return summary;
  });
}
