import { NextRequest, NextResponse } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { generatePcKey, hashPcKey } from "@/lib/invite-pc";
import { rateLimit } from "@/lib/rate-limit";

/**
 * POST { activate?: boolean }
 * Creates the PC key: 32 random bytes, base64url. Only its SHA-256 is stored;
 * the key is returned ONCE, in this response, and can never be read again.
 * Calling it again replaces the key, which disconnects every PC that uses the
 * old one. With activate: true it also selects "WhatsApp from this PC" as the
 * way of sending, so the owner does not need a separate Save.
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:pckey:${email}`, 10, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req, 2_000);
    const activate = body.activate === true;
    const key = generatePcKey();
    // The last heartbeat belongs to the old key: clear it so the status does not show a PC that can no longer connect.
    const patch = { agentKeyHash: hashPcKey(key), agentSeenAt: null, agentState: "", agentPhone: "", agentName: "", agentVersion: "", ...(activate ? { provider: "pc" } : {}) };
    await prisma.inviteSettings.upsert({ where: { id: "main" }, create: { id: "main", ...patch }, update: patch });
    // Audit that a key was created, never the key or its hash.
    await logAudit(prisma, { action: "PC_KEY_CREATED", entity: "InviteSettings", entityId: "main", metadata: { email, activated: activate } });
    return NextResponse.json({ key, pcKeySet: true, provider: activate ? "pc" : undefined }, { headers: { "Cache-Control": "no-store" } });
  });
}
