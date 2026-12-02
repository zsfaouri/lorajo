import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { getSender } from "@/lib/invite-sender";
import { FALLBACK_TEMPLATES, eventValuesFor, renderTemplate } from "@/lib/invite-template";
import { siteUrl } from "@/lib/seo";

/**
 * GET ?inviteeId=...&templateId=... (templateId optional: the first template
 * in the invitee's language is used, then a built-in fallback).
 * Returns the filled message and a wa.me click-to-chat URL. Sending is manual.
 */
export async function GET(req: NextRequest) {
  const inviteeParam = req.nextUrl.searchParams.get("inviteeId") ?? "";
  const templateParam = req.nextUrl.searchParams.get("templateId");
  return inviteAdmin(async ({ prisma }) => {
    const inviteeId = idParam(inviteeParam);
    const invitee = await prisma.invitee.findUnique({ where: { id: inviteeId }, include: { event: true } });
    if (!invitee) throw new ApiError(404, "Not found");

    let body: string | null = null;
    if (templateParam) {
      const t = await prisma.inviteTemplate.findUnique({ where: { id: idParam(templateParam) } });
      if (!t) throw new ApiError(404, "Template not found");
      body = t.body;
    } else {
      const t = await prisma.inviteTemplate.findFirst({ where: { language: invitee.language }, orderBy: { createdAt: "asc" } });
      body = t?.body ?? FALLBACK_TEMPLATES[invitee.language];
    }

    const v = eventValuesFor(invitee.event, invitee.language);
    const rsvpLink = `${siteUrl()}/rsvp/${invitee.token}`;
    const message = renderTemplate(body, { name: invitee.name, event: v.event, date: v.date, location: v.location, rsvp_link: rsvpLink });
    const prepared = await getSender().prepare({ phone: invitee.phone, email: invitee.email, message });
    return { message, rsvpLink, waUrl: prepared.mode === "manual" ? prepared.url : null, hasPhone: Boolean(invitee.phone) };
  });
}
