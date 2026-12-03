import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { pickInviteeData } from "@/lib/invite-invitees";
import { generateInviteToken } from "@/lib/invite-token";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma }) => {
    const eventId = idParam(id);
    // Admin-only: the token is returned so the UI can build copy-link buttons.
    return prisma.invitee.findMany({
      where: { eventId },
      // The message body is not included here (it can be long); use render-message for a preview.
      include: { message: { select: { id: true, status: true, provider: true, error: true, attempts: true, sentAt: true, recipientSnapshotAt: true, queuedAt: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 5000,
    });
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(id);
    const data = pickInviteeData(await readJsonObject(req), "create");

    const event = await prisma.inviteEvent.findUnique({ where: { id: eventId }, select: { id: true } });
    if (!event) throw new ApiError(404, "Not found");

    if (data.phone) {
      const dup = await prisma.invitee.findFirst({ where: { eventId, phone: data.phone }, select: { id: true } });
      if (dup) throw new ApiError(409, "That phone number is already invited to this event");
    }

    const invitee = await prisma.invitee.create({
      data: {
        eventId,
        name: data.name as string,
        phone: data.phone ?? null,
        email: data.email ?? null,
        language: data.language ?? "EN",
        partySize: data.partySize ?? 1,
        token: generateInviteToken(),
      },
    });
    await logAudit(prisma, { action: "CREATE", entity: "Invitee", entityId: invitee.id, metadata: { email, eventId } });
    return invitee;
  });
}
