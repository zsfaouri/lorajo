import { NextResponse } from "next/server";

import { safeEqual } from "@/lib/invite-crypto";
import { applyInboundReply } from "@/lib/invite-reply";
import { loadSettings } from "@/lib/invite-settings";
import { getPrisma } from "@/lib/prisma";
import { rateLimit, requestIp } from "@/lib/rate-limit";

/**
 * Inbound replies from the optional bridge and from OpenWA (replaces the
 * reference's /api/rsvp/inbound and /api/webhook/openwa). Protected by a
 * shared secret that is REQUIRED: with no secret configured every call is
 * refused. Send it as "Authorization: Bearer <secret>" or "X-Webhook-Secret".
 *
 * Accepted bodies:
 *   bridge  { "phone": "9627...", "text": "yes" }
 *   OpenWA  { "from": "9627...@c.us", "body": "yes", "type": "chat" }
 */
export const dynamic = "force-dynamic";

const MAX_BODY = 32 * 1024;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!rateLimit(`wa:inbound:${requestIp(request)}`, 300, 60_000)) return json({ error: "Too many requests" }, 429);
  const prisma = getPrisma();
  if (!prisma) return json({ error: "Unavailable" }, 503);

  try {
    const settings = await loadSettings(prisma);
    if (!settings.inboundSecret) return json({ error: "Inbound webhook is not configured" }, 503);
    const auth = request.headers.get("authorization") ?? "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7) : (request.headers.get("x-webhook-secret") ?? "");
    if (!given || !safeEqual(given, settings.inboundSecret)) return json({ error: "Unauthorized" }, 401);

    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "Too large" }, 413);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: "Too large" }, 413);
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return json({ error: "Invalid JSON" }, 400);
      body = parsed as Record<string, unknown>;
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    const type = body.type;
    if (typeof type === "string" && type !== "chat") return json({ ok: true, skipped: "not a text message" });

    const rawFrom = [body.phone, body.from, body.chatId].find((v): v is string => typeof v === "string" && v !== "") ?? "";
    if (/@g\.us$/i.test(rawFrom)) return json({ ok: true, skipped: "group message" }); // never act on group chats
    const text = [body.text, body.body, body.content].find((v): v is string => typeof v === "string" && v !== "") ?? "";
    if (!rawFrom || !text) return json({ ok: true, skipped: "no sender or text" });

    const source = typeof body.phone === "string" ? "bridge" : "openwa";
    const result = await applyInboundReply(prisma, { phone: rawFrom.replace(/@c\.us$/i, ""), text, source });
    return json({ ok: true, outcome: result.outcome });
  } catch (err) {
    console.error("WhatsApp inbound error:", err instanceof Error ? err.name : "unknown");
    return json({ error: "Internal error" }, 500);
  }
}
