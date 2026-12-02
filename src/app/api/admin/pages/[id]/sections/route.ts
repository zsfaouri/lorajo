import { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { withAdmin, parseBody } from "@/lib/api-helpers";
import { pickNewSection } from "@/lib/page-editor";
import { revalidatePublicContent } from "@/lib/revalidate";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma }) => {
    return prisma.pageSection.findMany({
      where: { pageId: id },
      orderBy: { sortOrder: "asc" },
      include: { blocks: { orderBy: { sortOrder: "asc" } } },
    });
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return withAdmin(async ({ prisma }) => {
    // Only known fields, validated. Never the raw request body.
    const body = pickNewSection(await parseBody<unknown>(req));

    let sortOrder = body.sortOrder;
    if (sortOrder === undefined) {
      const last = await prisma.pageSection.findFirst({
        where: { pageId: id },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = (last?.sortOrder ?? -1) + 1;
    }

    const section = await prisma.pageSection.create({
      data: {
        pageId: id,
        type: body.type,
        variant: body.variant,
        content: body.content as Prisma.InputJsonValue,
        settings: body.settings as Prisma.InputJsonValue,
        sortOrder,
        isVisible: body.isVisible,
        alignment: body.alignment,
      },
    });
    revalidatePublicContent();
    return section;
  });
}
