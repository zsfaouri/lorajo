import { NextRequest } from "next/server";

import { logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";

type Ctx = { params: Promise<{ id: string }> };

/**
 * One click full JSON backup of an event: the event, every guest (with RSVP
 * state) and every message row. Contains guest data and RSVP tokens, so it is
 * admin only and never cached. Provider secrets are not part of it.
 * There is no import: use it as an archive or to restore by hand.
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(id);
    const event = await prisma.inviteEvent.findUniqueOrThrow({ where: { id: eventId } });
    const [invitees, messages] = await Promise.all([
      prisma.invitee.findMany({ where: { eventId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 20000 }),
      prisma.inviteMessage.findMany({ where: { eventId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 20000 }),
    ]);
    const templateIds = Array.from(new Set(messages.flatMap((m) => (m.templateId ? [m.templateId] : []))));
    const templates = templateIds.length
      ? await prisma.inviteTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, name: true, language: true, body: true, isActive: true, mediaUrl: true, mediaName: true, mediaMimeType: true } })
      : [];
    const { sendLockedUntil: _lock, ...eventData } = event;
    void _lock;
    await logAudit(prisma, { action: "BACKUP_EXPORT", entity: "InviteEvent", entityId: eventId, metadata: { email, invitees: invitees.length, messages: messages.length } });

    const payload = { format: "lora-invitations-backup", version: 1, exportedAt: new Date().toISOString(), event: eventData, invitees, messages, templates };
    const safeName = event.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "event";
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="backup-${safeName}-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
