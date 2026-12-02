import { NextRequest } from "next/server";
import { ApiError, withAdmin, parseBody, logAudit } from "@/lib/api-helpers";
import { pickFooterColumn } from "@/lib/page-editor";
import { revalidatePublicContent } from "@/lib/revalidate";

export async function GET(req: NextRequest) {
  const locale = req.nextUrl.searchParams.get("locale");
  return withAdmin(async ({ prisma }) => {
    return prisma.footerColumn.findMany({
      where: locale ? { locale: locale as any } : undefined,
      orderBy: { sortOrder: "asc" },
    });
  });
}

export async function POST(req: NextRequest) {
  return withAdmin(async ({ prisma, email }) => {
    const raw = await parseBody<Record<string, unknown>>(req);
    const locale = raw?.locale === "AR" ? "AR" : raw?.locale === "EN" ? "EN" : null;
    if (!locale) throw new ApiError(400, "Invalid language");
    // Only title, content, links and sortOrder, validated. Never the raw request body.
    const body = pickFooterColumn(raw, null);
    if (!body.title) throw new ApiError(400, "Title is required");

    let sortOrder = body.sortOrder;
    if (sortOrder === undefined) {
      const last = await prisma.footerColumn.findFirst({
        where: { locale },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = (last?.sortOrder ?? -1) + 1;
    }

    const col = await prisma.footerColumn.create({
      data: {
        locale,
        title: body.title,
        sortOrder,
        content: body.content ?? {},
        links: body.links ?? [],
      },
    });
    await logAudit(prisma, { action: "CREATE", entity: "FooterColumn", entityId: col.id, after: col, metadata: { email } });
    revalidatePublicContent();
    return col;
  });
}
