import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, parseLanguage, readJsonObject, str } from "@/lib/invite-api";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const templateId = idParam(id);
    const body = await readJsonObject(req);
    const data: { name?: string; language?: "EN" | "AR"; body?: string } = {};
    const name = str(body, "name", { max: 100, label: "Name" });
    if (name !== undefined) {
      if (!name) throw new ApiError(400, "Name is required");
      data.name = name;
    }
    if ("language" in body) data.language = parseLanguage(body.language);
    const text = str(body, "body", { max: 2000, label: "Message" });
    if (text !== undefined) {
      if (!text) throw new ApiError(400, "Message is required");
      data.body = text;
    }
    if (Object.keys(data).length === 0) throw new ApiError(400, "Nothing to update");
    const template = await prisma.inviteTemplate.update({ where: { id: templateId }, data });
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
