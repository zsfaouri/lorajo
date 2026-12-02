import { NextRequest } from "next/server";

import { logAudit } from "@/lib/api-helpers";
import { inviteAdmin, parseLanguage, readJsonObject, str } from "@/lib/invite-api";

export async function GET() {
  return inviteAdmin(async ({ prisma }) =>
    prisma.inviteTemplate.findMany({ orderBy: [{ language: "asc" }, { createdAt: "asc" }], take: 200 }),
  );
}

export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    const body = await readJsonObject(req);
    const template = await prisma.inviteTemplate.create({
      data: {
        name: str(body, "name", { max: 100, required: true, label: "Name" }) as string,
        language: parseLanguage(body.language),
        body: str(body, "body", { max: 2000, required: true, label: "Message" }) as string,
      },
    });
    await logAudit(prisma, { action: "CREATE", entity: "InviteTemplate", entityId: template.id, metadata: { email } });
    return template;
  });
}
