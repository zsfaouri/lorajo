import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { CardRenderError, renderInviteCard } from "@/lib/invite-card";
import { DEFAULT_CARD_CONFIG, normalizeCardConfig, parseCardConfig } from "@/lib/invite-card-config";
import { parseCardImageSource } from "@/lib/invite-templates";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET ?templateId=...&name=...&language=AR|EN plus any CardConfig field and
 * imageUrl as query parameters. Fields in the query override the stored
 * template values, so the editor can preview unsaved changes. Admin only;
 * nothing is stored.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:card-preview:${email}`, 120, 60_000)) throw new ApiError(429, "Too many previews. Please wait a moment.");
    const templateId = q.get("templateId");
    let stored = { imageSource: "", config: { ...DEFAULT_CARD_CONFIG }, language: "AR" as "AR" | "EN" };
    if (templateId) {
      const t = await prisma.inviteTemplate.findUnique({ where: { id: idParam(templateId) }, select: { language: true, cardImageUrl: true, cardConfig: true } });
      if (!t) throw new ApiError(404, "Not found");
      stored = { imageSource: t.cardImageUrl, config: parseCardConfig(t.cardConfig), language: t.language };
    }
    const overrides: Record<string, unknown> = {};
    for (const key of ["x", "y", "align", "nameSize", "prefixSize", "prefixAr", "prefixEn", "color", "font"]) {
      if (q.has(key)) overrides[key] = q.get(key);
    }
    if (q.has("shadow")) overrides.shadow = q.get("shadow") !== "false" && q.get("shadow") !== "0";
    const config = normalizeCardConfig({ ...stored.config, ...overrides });
    const imageSource = q.has("imageUrl") ? parseCardImageSource(q.get("imageUrl") ?? "") : stored.imageSource;
    const language = q.get("language") === "EN" ? "EN" : q.get("language") === "AR" ? "AR" : stored.language;
    const name = (q.get("name") ?? "").slice(0, 80) || (language === "AR" ? "أحمد حداد" : "Ahmad Haddad");

    try {
      const card = await renderInviteCard({ imageSource, name, language, config, format: "jpeg" });
      return new Response(new Uint8Array(card.bytes), {
        headers: {
          "Content-Type": card.mimeType,
          "Content-Length": String(card.bytes.length),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'",
        },
      });
    } catch (err) {
      if (err instanceof CardRenderError) throw new ApiError(503, err.message);
      console.error("Card preview failed:", err instanceof Error ? err.name : "unknown");
      throw new ApiError(502, "The card image could not be loaded");
    }
  });
}
