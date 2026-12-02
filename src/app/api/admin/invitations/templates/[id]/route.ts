import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { pickTemplateData } from "@/lib/invite-templates";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const templateId = idParam(id);
    const { data, isActive } = pickTemplateData(await readJsonObject(req), "update");
    const current = await prisma.inviteTemplate.findUnique({ where: { id: templateId }, select: { language: true, isActive: true } });
    if (!current) throw new ApiError(404, "Not found");

    const language = data.language ?? current.language;
    const wantsActive = isActive ?? (data.language && data.language !== current.language ? false : current.isActive);
    const patch = { ...data, isActive: wantsActive };
    const template = wantsActive
      ? (
          await prisma.$transaction([
            prisma.inviteTemplate.updateMany({ where: { language, isActive: true, NOT: { id: templateId } }, data: { isActive: false } }),
            prisma.inviteTemplate.update({ where: { id: templateId }, data: patch }),
          ])
        )[1]
      : await prisma.inviteTemplate.update({ where: { id: templateId }, data: patch });
    await logAudit(prisma, { action: "UPDATE", entity: "InviteTemplate", entityId: templateId, metadata: { email } });
    return template;
  });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const templateId = idParam(id);
    await prisma.inviteTemplate.delete({ where: { id: templateId } });
    await logAudit(prisma, { action: "DELETE", entity: "InviteTemplate", entityId: templateId, metadata: { email } });
    return { deleted: true };
  });
}
