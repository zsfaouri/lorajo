import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { cardLinkLine, cardSourceFor, cardUrlFor } from "@/lib/invite-card-data";
import { prepareManual } from "@/lib/invite-sender";
import { chooseTemplate } from "@/lib/invite-send";
import { loadSettings } from "@/lib/invite-settings";
import { FALLBACK_TEMPLATES, renderTemplate, templateValuesFor } from "@/lib/invite-template";
import { siteUrl } from "@/lib/seo";

/**
 * GET ?inviteeId=...&templateId=... (templateId optional: the active template
 * of the guest's language is used, then the oldest one, then a built-in
 * fallback). Returns the filled message, the RSVP links and a wa.me
 * click-to-chat URL for the manual path. Nothing is sent or stored.
 */
export async function GET(req: NextRequest) {
  const inviteeParam = req.nextUrl.searchParams.get("inviteeId") ?? "";
  const templateParam = req.nextUrl.searchParams.get("templateId");
  return inviteAdmin(async ({ prisma }) => {
    const inviteeId = idParam(inviteeParam);
    const invitee = await prisma.invitee.findUnique({ where: { id: inviteeId }, include: { event: true } });
    if (!invitee) throw new ApiError(404, "Not found");

    const templates = await prisma.inviteTemplate.findMany({ take: 200 });
    const explicit = templateParam ? idParam(templateParam) : undefined;
    if (explicit && !templates.some((t) => t.id === explicit)) throw new ApiError(404, "Template not found");
    const chosen = chooseTemplate(templates, invitee.language, explicit);

    const base = siteUrl();
    const values = templateValuesFor(invitee, invitee.event, base);
    let message = renderTemplate(chosen?.body ?? FALLBACK_TEMPLATES[invitee.language], values);
    // Personalised card: the RSVP page already shows it, so the link is only added to the
    // click-to-chat text when the setting says so.
    const card = await cardSourceFor(prisma, invitee.language);
    const cardUrl = card ? cardUrlFor(base, invitee.token) : null;
    if (cardUrl && (await loadSettings(prisma)).includeCardLinkInText) message = `${message}\n\n${cardLinkLine(invitee.language, cardUrl)}`;
    const manual = prepareManual(invitee.phone, message);
    const full = chosen ? templates.find((t) => t.id === chosen.id) : undefined;
    return {
      cardUrl,
      hasCard: Boolean(cardUrl),
      message,
      rsvpLink: values.rsvp_link,
      attendingLink: values.attending_link,
      notAttendingLink: values.not_attending_link,
      waUrl: manual.url,
      hasPhone: Boolean(invitee.phone),
      templateId: chosen?.id ?? null,
      hasImage: Boolean(full && (full.mediaUrl || full.mediaDriveId)),
    };
  });
}
