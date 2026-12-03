import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, parseLanguage, readJsonObject } from "@/lib/invite-api";
import { DEFAULT_CARD_CONFIG, resolveCardImage } from "@/lib/invite-card-config";
import type { EventCardText } from "@/lib/invite-card-text";
import { normalizePhone } from "@/lib/invite-phone";
import { safeProviderError } from "@/lib/invite-redact";
import { chooseTemplate } from "@/lib/invite-send";
import { createSender, prepareManual, type OutgoingMedia } from "@/lib/invite-sender";
import { loadSettings, secretValues } from "@/lib/invite-settings";
import { FALLBACK_TEMPLATES, renderTemplate, templateValuesFor } from "@/lib/invite-template";
import { rateLimit } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/seo";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST { phone, language?: "EN" | "AR", eventId? }
 * "Test: send me a message": the active template of the language, filled with
 * a sample guest ("Test" + the admin's phone) and the event's wording (or a
 * sample event), sent to the typed number through the configured provider
 * with a sample card attached. Nothing is stored: no guest, no message row,
 * no sent counter. With the manual provider it returns the wa.me link instead.
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:test-send:${email}`, 5, 60_000)) throw new ApiError(429, "Too many test messages. Please wait a minute.");
    const body = await readJsonObject(req, 4_000);
    const phone = normalizePhone(typeof body.phone === "string" ? body.phone : "");
    if (!phone) throw new ApiError(400, "Enter a valid phone number with the country code, for example 962791234567");
    const language = "language" in body ? parseLanguage(body.language) : "EN";

    let event: EventCardText & { cardImage: string; title: string; titleAr: string; location: string; locationAr: string; startsAt: Date | null } = {
      title: "Test invitation",
      titleAr: "دعوة تجريبية",
      startsAt: new Date(Date.now() + 7 * 24 * 3600_000),
      location: "Paris Square, Jabal Al-Luweibdeh, Amman",
      locationAr: "دوار باريس، جبل اللويبدة، عمّان",
      details: "This is a test message from the admin page",
      detailsAr: "هذه رسالة تجريبية من صفحة الإدارة",
      cardImage: "",
    };
    if (typeof body.eventId === "string" && body.eventId) {
      const e = await prisma.inviteEvent.findUnique({
        where: { id: idParam(body.eventId) },
        select: { title: true, titleAr: true, startsAt: true, location: true, locationAr: true, details: true, detailsAr: true, cardImage: true },
      });
      if (!e) throw new ApiError(404, "Event not found");
      event = e;
    }

    const templates = await prisma.inviteTemplate.findMany({ take: 200 });
    const template = chooseTemplate(templates, language);
    const full = template ? templates.find((t) => t.id === template.id) : undefined;
    const sample = { name: language === "AR" ? "ضيف تجريبي" : "Test guest", phone, token: "test0000000000000000test", language };
    const marker = language === "AR" ? "(رسالة تجريبية)" : "(test message)";
    const message = `${renderTemplate(template?.body ?? FALLBACK_TEMPLATES[language], templateValuesFor(sample, event, siteUrl()))}\n\n${marker}`;

    const settings = await loadSettings(prisma);
    if (settings.provider === "manual") {
      return { provider: "manual", sent: false, waUrl: prepareManual(phone, message).url, message };
    }
    if (settings.provider === "pc") {
      throw new ApiError(400, "The test message is not available with the PC sender. Add yourself as a guest of an event and send from there.");
    }
    const sender = createSender(settings);
    if (!sender.isConfigured()) throw new ApiError(400, "WhatsApp is not connected yet. Save the provider settings first.");

    let media: OutgoingMedia | null = null;
    try {
      const { renderInviteCard } = await import("@/lib/invite-card");
      const { parseCardConfig } = await import("@/lib/invite-card-config");
      const card = await renderInviteCard({
        imageSource: resolveCardImage(event.cardImage, full?.cardImageUrl),
        name: sample.name,
        language,
        config: full ? parseCardConfig(full.cardConfig) : { ...DEFAULT_CARD_CONFIG },
        event,
        format: "jpeg",
      });
      media = { bytes: card.bytes, mimeType: card.mimeType, name: "invitation.jpg" };
    } catch (err) {
      // The text still goes out; the response says the card was not attached.
      console.error("Test card render failed:", err instanceof Error ? err.name : "unknown");
    }

    try {
      const result = await sender.send({ phone, message, media });
      await logAudit(prisma, { action: "TEST_MESSAGE", entity: "InviteSettings", metadata: { email, provider: settings.provider, withCard: Boolean(media) } });
      return { provider: settings.provider, sent: true, providerMessageId: result.providerMessageId.slice(0, 200), withCard: Boolean(media), message };
    } catch (err) {
      throw new ApiError(502, safeProviderError(err, secretValues(settings)));
    }
  });
}
