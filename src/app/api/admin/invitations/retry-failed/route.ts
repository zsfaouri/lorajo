import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { requeueFailed } from "@/lib/invite-pc";
import { createSender } from "@/lib/invite-sender";
import { SEND_CONFIRM_PHRASE, failedMessageIds, maxBatchFor, sendMessages } from "@/lib/invite-send";
import { loadSettings, secretValues } from "@/lib/invite-settings";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/seo";

export const maxDuration = 300;

/**
 * POST { eventId, confirm: "SEND SELECTED" }
 * Retries one batch of FAILED messages of the event. `remainingFailed` tells
 * the client whether to call again (messages that fail again are retried on
 * the next explicit click, not in a loop, so `remainingFailed` only counts
 * those not attempted in this call).
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:send:${email}`, 60, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req, 2_000);
    if (body.confirm !== SEND_CONFIRM_PHRASE) throw new ApiError(400, `Type ${SEND_CONFIRM_PHRASE} to confirm sending`);
    const eventId = idParam(typeof body.eventId === "string" ? body.eventId : "");

    const settings = await loadSettings(prisma);
    if (settings.provider === "pc") {
      // PC sender: the failed messages go back in the queue, the PC sends them.
      if (!settings.pcKeySet) throw new ApiError(400, "Create a PC key first (Connect WhatsApp), then start the PC sender.");
      const { queued } = await requeueFailed(prisma, eventId);
      await logAudit(prisma, { action: "RETRY_FAILED", entity: "InviteMessage", metadata: { email, eventId, provider: "pc", queued } });
      return { sent: 0, failed: 0, skipped: 0, remaining: 0, remainingIds: [], results: [], totalFailed: queued, remainingFailed: 0, queued };
    }
    const batch = maxBatchFor(settings.provider);
    if (batch === 0) throw new ApiError(400, "The provider is set to manual. Choose Meta, Personal or OpenWA in the settings.");
    const { ids, total } = await failedMessageIds(prisma, eventId, batch);
    if (ids.length === 0) return { sent: 0, failed: 0, skipped: 0, remaining: 0, remainingIds: [], results: [], totalFailed: 0, remainingFailed: 0 };

    const summary = await sendMessages(prisma, eventId, ids, {
      sender: createSender(settings),
      provider: settings.provider,
      baseUrl: siteUrl(),
      secrets: secretValues(settings),
    });
    await logAudit(prisma, {
      action: "RETRY_FAILED",
      entity: "InviteMessage",
      metadata: { email, eventId, provider: settings.provider, attempted: ids.length, sent: summary.sent, failed: summary.failed },
    });
    return { ...summary, totalFailed: total, remainingFailed: Math.max(0, total - ids.length) + summary.remaining };
  });
}
