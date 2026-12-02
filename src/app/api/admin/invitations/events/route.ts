import { NextRequest } from "next/server";

import { logAudit } from "@/lib/api-helpers";
import { inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { buildStats, emptyStats, pickEventData } from "@/lib/invite-events";

export async function GET() {
  return inviteAdmin(async ({ prisma }) => {
    const [events, groups, sent] = await Promise.all([
      prisma.inviteEvent.findMany({ orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }], take: 500 }),
      prisma.invitee.groupBy({ by: ["eventId", "rsvp"], _count: { _all: true }, _sum: { partySize: true } }),
      prisma.invitee.groupBy({ by: ["eventId"], where: { sentAt: { not: null } }, _count: { _all: true } }),
    ]);
    const stats = buildStats(groups, sent);
    return events.map((e) => ({ ...e, stats: stats.get(e.id) ?? emptyStats() }));
  });
}

export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    const body = await readJsonObject(req);
    const data = pickEventData(body, "create");
    const event = await prisma.inviteEvent.create({
      data: { ...data, title: data.title as string },
    });
    await logAudit(prisma, { action: "CREATE", entity: "InviteEvent", entityId: event.id, metadata: { email } });
    return event;
  });
}
