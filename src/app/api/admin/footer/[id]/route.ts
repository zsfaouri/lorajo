import { NextRequest } from "next/server";
import { withAdmin, parseBody, logAudit } from "@/lib/api-helpers";
import { pickFooterColumn } from "@/lib/page-editor";
import { revalidatePublicContent } from "@/lib/revalidate";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma, email }) => {
    const before = await prisma.footerColumn.findUniqueOrThrow({ where: { id } });
    // Only title, content, links and sortOrder, validated. Never the raw request body.
    const data = pickFooterColumn(await parseBody<unknown>(req), before.content ?? {});
    const col = await prisma.footerColumn.update({ where: { id }, data });
    await logAudit(prisma, { action: "UPDATE", entity: "FooterColumn", entityId: id, before, after: col, metadata: { email } });
    revalidatePublicContent();
    return col;
  });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma, email }) => {
    const before = await prisma.footerColumn.findUniqueOrThrow({ where: { id } });
    await prisma.footerColumn.delete({ where: { id } });
    await logAudit(prisma, { action: "DELETE", entity: "FooterColumn", entityId: id, before, metadata: { email } });
    revalidatePublicContent();
    return { deleted: true };
  });
}
