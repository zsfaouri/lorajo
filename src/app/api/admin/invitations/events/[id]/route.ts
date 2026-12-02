import { NextRequest } from "next/server";

import { logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { buildStats, emptyStats, pickEventData } from "@/lib/invite-events";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma }) => {
    const eventId = idParam(id);
    const [event, groups, sent] = await Promise.all([
      prisma.inviteEvent.findUniqueOrThrow({ where: { id: eventId } }),
      prisma.invitee.groupBy({ by: ["eventId", "rsvp"], where: { eventId }, _count: { _all: true }, _sum: { partySize: true } }),
      prisma.invitee.groupBy({ by: ["eventId"], where: { eventId, sentAt: { not: null } }, _count: { _all: true } }),
    ]);
    return { ...event, stats: buildStats(groups, sent).get(eventId) ?? emptyStats() };
  });
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(id);
    const data = pickEventData(await readJsonObject(req), "update");
    const event = await prisma.inviteEvent.update({ where: { id: eventId }, data });
    await logAudit(prisma, { action: "UPDATE", entity: "InviteEvent", entityId: eventId, metadata: { email, fields: Object.keys(data) } });
    return event;
  });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(id);
    await prisma.inviteEvent.delete({ where: { id: eventId } }); // invitees cascade
    await logAudit(prisma, { action: "DELETE", entity: "InviteEvent", entityId: eventId, metadata: { email } });
    return { deleted: true };
  });
}
