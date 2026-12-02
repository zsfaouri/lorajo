import { NextResponse } from "next/server";

import { safeEqual } from "@/lib/invite-crypto";
import { applyInboundReply, extractMetaMessages, isSafeChallenge, verifyMetaSignature } from "@/lib/invite-reply";
import { loadSettings } from "@/lib/invite-settings";
import { getPrisma } from "@/lib/prisma";
import { rateLimit, requestIp } from "@/lib/rate-limit";

/**
 * Meta WhatsApp Cloud API webhook. PUBLIC by necessity (Meta calls it), so it
 * is the only public route besides RSVP respond that writes data.
 *
 *  GET   verification handshake: hub.verify_token is compared in constant time
 *        with the stored verify token. Fails closed when no token is set.
 *  POST  incoming messages. X-Hub-Signature-256 is verified with the app
 *        secret when one is configured (set META_APP_SECRET or save it in the
 *        settings: without it anyone who knows the URL can post fake replies,
 *        although only exact phone matches of OPEN events can be changed).
 *
 * Replies are only parsed into YES / NO. Nothing is ever sent back.
 */
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;
let warnedNoSecret = false;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!rateLimit(`wa:verify:${requestIp(request)}`, 30, 60_000)) return new Response("Too many requests", { status: 429 });
  const prisma = getPrisma();
  if (!prisma) return new Response("Unavailable", { status: 503 });
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge");
    const settings = await loadSettings(prisma);
    if (url.searchParams.get("hub.mode") === "subscribe" && settings.verifyToken && token && safeEqual(token, settings.verifyToken) && isSafeChallenge(challenge)) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
    }
    return new Response("Forbidden", { status: 403 });
  } catch {
    return new Response("Error", { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!rateLimit(`wa:hook:${requestIp(request)}`, 600, 60_000)) return json({ error: "Too many requests" }, 429);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "Too large" }, 413);
  const prisma = getPrisma();
  if (!prisma) return json({ error: "Unavailable" }, 503);

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: "Too large" }, 413);

    const settings = await loadSettings(prisma);
    if (settings.appSecret) {
      if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), settings.appSecret)) return json({ error: "Invalid signature" }, 401);
    } else if (!warnedNoSecret) {
      warnedNoSecret = true;
      console.warn("WhatsApp webhook: no app secret configured, request signatures are NOT verified.");
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    let updated = 0;
    for (const message of extractMetaMessages(payload)) {
      const result = await applyInboundReply(prisma, { phone: message.from, text: message.text, source: "meta" });
      if (result.outcome === "updated") updated++;
    }
    // Always 200 for a valid delivery so Meta does not keep retrying.
    return json({ ok: true, updated });
  } catch (err) {
    console.error("WhatsApp webhook error:", err instanceof Error ? err.name : "unknown");
    return json({ error: "Internal error" }, 500);
  }
}
