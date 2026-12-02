import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { pickInviteeData } from "@/lib/invite-invitees";

type Ctx = { params: Promise<{ id: string; inviteeId: string }> };

export async function PUT(req: NextRequest, { params }: Ctx) {
  const p = await params;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(p.id);
    const inviteeId = idParam(p.inviteeId);
    const data = pickInviteeData(await readJsonObject(req), "update");

    // Scope by BOTH ids so an invitee can only be changed through its own event.
    const existing = await prisma.invitee.findFirst({ where: { id: inviteeId, eventId }, select: { id: true } });
    if (!existing) throw new ApiError(404, "Not found");

    if (data.phone) {
      const dup = await prisma.invitee.findFirst({
        where: { eventId, phone: data.phone, NOT: { id: inviteeId } },
        select: { id: true },
      });
      if (dup) throw new ApiError(409, "That phone number is already invited to this event");
    }

    const invitee = await prisma.invitee.update({ where: { id: inviteeId }, data });
    await logAudit(prisma, { action: "UPDATE", entity: "Invitee", entityId: inviteeId, metadata: { email, eventId, fields: Object.keys(data) } });
    return invitee;
  });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const p = await params;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(p.id);
    const inviteeId = idParam(p.inviteeId);
    const { count } = await prisma.invitee.deleteMany({ where: { id: inviteeId, eventId } });
    if (count === 0) throw new ApiError(404, "Not found");
    await logAudit(prisma, { action: "DELETE", entity: "Invitee", entityId: inviteeId, metadata: { email, eventId } });
    return { deleted: true };
  });
}
