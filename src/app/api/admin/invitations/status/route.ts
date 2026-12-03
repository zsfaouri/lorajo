import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { createSender } from "@/lib/invite-sender";
import { maxBatchFor } from "@/lib/invite-send";
import { loadSettings, publicAgent } from "@/lib/invite-settings";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/seo";

export const maxDuration = 30;

async function build(prisma: Parameters<typeof loadSettings>[0], action: "check" | "start") {
  const settings = await loadSettings(prisma);
  const sender = createSender(settings);
  const status = action === "start" ? await sender.start() : await sender.status();
  const base = siteUrl();
  return {
    ...status,
    throttleMs: sender.throttleMs,
    maxBatch: maxBatchFor(settings.provider),
    webhooks: { meta: `${base}/api/whatsapp/webhook`, inbound: `${base}/api/whatsapp/inbound` },
    // PC sender: whether a key exists and the live state from its heartbeats.
    pcKeySet: settings.pcKeySet,
    agent: publicAgent(settings),
  };
}

/** Live connection check for the selected provider (this is the "test connection" button). */
export async function GET() {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:status:${email}`, 60, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    return build(prisma, "check");
  });
}

/** Body { action: "start" }: starts the QR session on the personal bridge. */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:status:${email}`, 30, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req, 2_000);
    if (body.action !== "start") throw new ApiError(400, "Unknown action");
    return build(prisma, "start");
  });
}
