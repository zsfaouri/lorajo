import { NextRequest } from "next/server";

import { logAudit } from "@/lib/api-helpers";
import { inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { pickTemplateData } from "@/lib/invite-templates";

export async function GET() {
  return inviteAdmin(async ({ prisma }) =>
    prisma.inviteTemplate.findMany({ orderBy: [{ language: "asc" }, { createdAt: "asc" }], take: 200 }),
  );
}

export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    const { data, isActive } = pickTemplateData(await readJsonObject(req), "create");
    const create = { ...data, name: data.name as string, language: data.language as "EN" | "AR", body: data.body as string };
    // Only one active template per language: switch the others off in the same transaction.
    const template = isActive
      ? (
          await prisma.$transaction([
            prisma.inviteTemplate.updateMany({ where: { language: create.language, isActive: true }, data: { isActive: false } }),
            prisma.inviteTemplate.create({ data: { ...create, isActive: true } }),
          ])
        )[1]
      : await prisma.inviteTemplate.create({ data: create });
    await logAudit(prisma, { action: "CREATE", entity: "InviteTemplate", entityId: template.id, metadata: { email } });
    return template;
  });
}
