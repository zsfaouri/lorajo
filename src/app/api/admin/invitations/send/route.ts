import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, parseIdList, readJsonObject } from "@/lib/invite-api";
import { queueMessages } from "@/lib/invite-pc";
import { createSender } from "@/lib/invite-sender";
import { MAX_BATCH_HARD, SEND_CONFIRM_PHRASE, prepareMessages, sendMessages } from "@/lib/invite-send";
import { loadSettings, secretValues } from "@/lib/invite-settings";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/seo";

/** Up to 300 s on a plan that allows it. The send loop stops itself before this (see INVITE_SEND_BUDGET_SECONDS). */
export const maxDuration = 300;

/**
 * POST { eventId, messageIds | inviteeIds, confirm: "SEND SELECTED" }
 * Sends real WhatsApp messages through the configured provider, throttled per
 * provider. The client calls this in a loop with at most `maxBatch` ids (see
 * GET /status) until `remaining` is 0. SENT messages are skipped. One send per
 * event at a time.
 *
 * With the PC sender (provider "pc") nothing is sent from here: the prepared
 * messages are put in the queue (QUEUED) and the PC picks them up. The answer
 * then has `queued` and all the send counters at 0.
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:send:${email}`, 60, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req);
    if (body.confirm !== SEND_CONFIRM_PHRASE) throw new ApiError(400, `Type ${SEND_CONFIRM_PHRASE} to confirm sending`);
    const eventId = idParam(typeof body.eventId === "string" ? body.eventId : "");

    let messageIds: string[];
    if (body.messageIds !== undefined) {
      messageIds = parseIdList(body.messageIds, "messageIds", MAX_BATCH_HARD);
    } else {
      const inviteeIds = parseIdList(body.inviteeIds, "inviteeIds", MAX_BATCH_HARD);
      await prepareMessages(prisma, { eventId, inviteeIds, baseUrl: siteUrl() });
      const rows = await prisma.inviteMessage.findMany({ where: { eventId, inviteeId: { in: inviteeIds } }, select: { id: true } });
      messageIds = rows.map((r) => r.id);
      if (messageIds.length === 0) throw new ApiError(400, "None of the selected guests has a phone number");
    }

    const settings = await loadSettings(prisma);
    if (settings.provider === "pc") {
      if (!settings.pcKeySet) throw new ApiError(400, "Create a PC key first (Connect WhatsApp), then start the PC sender.");
      const queue = await queueMessages(prisma, eventId, messageIds);
      await logAudit(prisma, { action: "QUEUE_MESSAGES", entity: "InviteMessage", metadata: { email, eventId, provider: "pc", requested: messageIds.length, queued: queue.queued, skipped: queue.skipped } });
      return { sent: 0, failed: 0, skipped: queue.skipped, remaining: 0, remainingIds: [], results: [], queued: queue.queued };
    }
    const summary = await sendMessages(prisma, eventId, messageIds, {
      sender: createSender(settings),
      provider: settings.provider,
      baseUrl: siteUrl(),
      secrets: secretValues(settings),
    });
    await logAudit(prisma, {
      action: "SEND_MESSAGES",
      entity: "InviteMessage",
      metadata: { email, eventId, provider: settings.provider, requested: messageIds.length, sent: summary.sent, failed: summary.failed, skipped: summary.skipped, remaining: summary.remaining },
    });
    return summary;
  });
}
