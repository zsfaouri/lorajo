import { NextRequest } from "next/server";
import { withAdmin, parseBody, logAudit } from "@/lib/api-helpers";
import { pickPageUpdate } from "@/lib/page-editor";
import { revalidatePublicContent } from "@/lib/revalidate";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma }) => {
    return prisma.page.findUniqueOrThrow({
      where: { id },
      include: {
        sections: {
          orderBy: { sortOrder: "asc" },
          include: { blocks: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma, email }) => {
    const before = await prisma.page.findUniqueOrThrow({ where: { id } });
    // Only the fields a page may change, validated and clamped. Never the raw request body.
    const data = pickPageUpdate(await parseBody<unknown>(req));
    const page = await prisma.page.update({ where: { id }, data });
    await logAudit(prisma, { action: "UPDATE", entity: "Page", entityId: id, before, after: page, metadata: { email } });
    revalidatePublicContent();
    return page;
  });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma, email }) => {
    const before = await prisma.page.findUniqueOrThrow({ where: { id } });
    await prisma.page.delete({ where: { id } });
    await logAudit(prisma, { action: "DELETE", entity: "Page", entityId: id, before, metadata: { email } });
    revalidatePublicContent();
    return { deleted: true };
  });
}
