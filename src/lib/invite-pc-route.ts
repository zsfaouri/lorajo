import { NextResponse } from "next/server";
import type { PrismaClient } from "@prisma/client";

import { ApiError } from "@/lib/api-helpers";
import { authenticatePcAgent, type PcSettingsRow } from "@/lib/invite-pc";
import { getPrisma } from "@/lib/prisma";
import { rateLimit, requestIp } from "@/lib/rate-limit";

const MAX_BODY = 16 * 1024;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export type PcRouteContext = { prisma: PrismaClient; body: Record<string, unknown>; settings: NonNullable<PcSettingsRow> };

/**
 * Wrapper of the public PC sender API (/api/pc-sender/*). No cookies, no admin
 * session: the only credential is "Authorization: Bearer <PC key>".
 *  - rate limited per IP,
 *  - a missing key, a wrong key and "no key was ever created" all give the
 *    same 401 with the same body,
 *  - the body is read only after the key was accepted, with a size limit,
 *  - errors are logged by name only: never the key, a phone number or a text.
 */
export async function pcAgentRoute(request: Request, handler: (ctx: PcRouteContext) => Promise<Record<string, unknown>>): Promise<NextResponse> {
  if (!rateLimit(`pc:ip:${requestIp(request)}`, 240, 60_000)) return json({ error: "Too many requests" }, 429);
  const prisma = getPrisma();
  if (!prisma) return json({ error: "Unavailable" }, 503);
  try {
    const settings = await authenticatePcAgent(prisma, request);
    if (!settings) return json({ error: "Unauthorized" }, 401);

    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "Too large" }, 413);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: "Too large" }, 413);
    let body: Record<string, unknown> = {};
    if (raw.trim() !== "") {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return json({ error: "Invalid JSON" }, 400);
        body = parsed as Record<string, unknown>;
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }
    }
    return json(await handler({ prisma, body, settings }));
  } catch (err) {
    if (err instanceof ApiError) return json({ error: err.message }, err.status);
    console.error("PC sender API error:", err instanceof Error ? err.name : "unknown");
    return json({ error: "Internal error" }, 500);
  }
}
