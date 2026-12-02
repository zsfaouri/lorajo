import { NextRequest } from "next/server";
import { ApiError, withAdmin, parseBody } from "@/lib/api-helpers";
import { revalidatePublicContent } from "@/lib/revalidate";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: pageId } = await params;
  return withAdmin(async ({ prisma }) => {
    const { orderedIds } = await parseBody<{ orderedIds: unknown }>(req);
    if (!Array.isArray(orderedIds) || orderedIds.length > 500 || orderedIds.some((item) => typeof item !== "string")) {
      throw new ApiError(400, "Invalid request");
    }
    // updateMany with the page id: a section of another page can not be moved through this page.
    await Promise.all(
      (orderedIds as string[]).map((id, i) =>
        prisma.pageSection.updateMany({ where: { id, pageId }, data: { sortOrder: i } }),
      ),
    );
    revalidatePublicContent();
    return { reordered: true };
  });
}
