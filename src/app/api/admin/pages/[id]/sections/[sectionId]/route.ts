import { NextRequest } from "next/server";
import { withAdmin, parseBody, logAudit } from "@/lib/api-helpers";
import { saveSection } from "@/lib/page-editor";
import { revalidatePublicContent } from "@/lib/revalidate";

/**
 * Body: any of { patch: { content, settings } } (form fields, validated against the content
 * schema and merged into the stored JSON), { rawContent, rawSettings } (Advanced JSON, replaces
 * the object), variant, isVisible, alignment, spacing, background.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; sectionId: string }> },
) {
  const { id, sectionId } = await params;
  return withAdmin(async ({ prisma, email }) => {
    const body = await parseBody<unknown>(req);
    const { section, before } = await saveSection(prisma, id, sectionId, body);
    await logAudit(prisma, {
      action: "UPDATE",
      entity: "PageSection",
      entityId: sectionId,
      before: { content: before.content, settings: before.settings, variant: before.variant, isVisible: before.isVisible },
      after: { content: section.content, settings: section.settings, variant: section.variant, isVisible: section.isVisible },
      metadata: { email, pageId: id },
    });
    revalidatePublicContent();
    return section;
  });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; sectionId: string }> },
) {
  const { id, sectionId } = await params;
  return withAdmin(async ({ prisma }) => {
    // deleteMany with the page id: a section of another page can not be deleted through this page.
    await prisma.pageSection.deleteMany({ where: { id: sectionId, pageId: id } });
    const remaining = await prisma.pageSection.findMany({
      where: { pageId: id },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    });
    await Promise.all(
      remaining.map((s: any, i: number) =>
        prisma.pageSection.update({ where: { id: s.id }, data: { sortOrder: i } }),
      ),
    );
    revalidatePublicContent();
    return { deleted: true };
  });
}
