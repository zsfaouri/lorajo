import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { CardRenderError, renderInviteCard } from "@/lib/invite-card";
import { DEFAULT_CARD_CONFIG, normalizeCardConfig, parseCardConfig, resolveCardImage } from "@/lib/invite-card-config";
import type { EventCardText } from "@/lib/invite-card-text";
import { parseCardImageSource } from "@/lib/invite-templates";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET ?templateId=...&eventId=...&name=...&language=AR|EN plus any CardConfig
 * field and imageUrl as query parameters. Fields in the query override the
 * stored template values, so the editor can preview unsaved changes. With an
 * eventId the real event wording (and the event's own background choice) is
 * drawn; without one a sample event is used. Admin only; nothing is stored.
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
    const flag = (key: string) => q.get(key) !== "false" && q.get(key) !== "0";
    if (q.has("shadow")) overrides.shadow = flag("shadow");
    if (q.has("showLogo")) overrides.showLogo = flag("showLogo");
    if (q.has("showDetails")) overrides.showDetails = flag("showDetails");
    const config = normalizeCardConfig({ ...stored.config, ...overrides });
    const language = q.get("language") === "EN" ? "EN" : q.get("language") === "AR" ? "AR" : stored.language;
    const name = (q.get("name") ?? "").slice(0, 80) || (language === "AR" ? "أحمد حداد" : "Ahmad Haddad");

    let event: EventCardText & { cardImage: string } = {
      title: "Luweibdeh Spring Walk 2026",
      titleAr: "مسيرة اللويبدة الربيعية 2026",
      startsAt: new Date("2026-03-14T18:00:00+03:00"),
      location: "Paris Square, Jabal Al-Luweibdeh, Amman",
      locationAr: "دوار باريس، جبل اللويبدة، عمّان",
      details: "Dress code: smart casual",
      detailsAr: "اللباس: رسمي مريح",
      cardImage: "",
    };
    const eventId = q.get("eventId");
    if (eventId) {
      const e = await prisma.inviteEvent.findUnique({
        where: { id: idParam(eventId) },
        select: { title: true, titleAr: true, startsAt: true, location: true, locationAr: true, details: true, detailsAr: true, cardImage: true },
      });
      if (!e) throw new ApiError(404, "Event not found");
      event = e;
    }
    // Query overrides the template value; the event's own choice (or ?eventImage=) wins over both, like a real card.
    const templateImage = q.has("imageUrl") ? parseCardImageSource(q.get("imageUrl") ?? "") : stored.imageSource;
    const eventImage = q.has("eventImage") ? parseCardImageSource(q.get("eventImage") ?? "") : event.cardImage;
    const imageSource = resolveCardImage(eventImage, templateImage);

    try {
      const card = await renderInviteCard({ imageSource, name, language, config, event, format: "jpeg" });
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
