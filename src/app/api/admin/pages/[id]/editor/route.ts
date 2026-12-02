import { NextRequest } from "next/server";

import { withAdmin, parseBody, logAudit } from "@/lib/api-helpers";
import { loadEditor, saveMergedBlock } from "@/lib/page-editor";
import { revalidatePublicContent } from "@/lib/revalidate";

/** Everything the page editor shows: page details, notices and the editable blocks. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withAdmin(async ({ prisma }) => loadEditor(prisma, id));
}

/** Saves one block of the merged Who we are page: { blockId, patch: { content, settings } }. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withAdmin(async ({ prisma, email }) => {
    const body = await parseBody<unknown>(req);
    const result = await saveMergedBlock(prisma, id, body);
    await logAudit(prisma, {
      action: result.created ? "CREATE" : "UPDATE",
      entity: "PageSection",
      entityId: result.section.id,
      before: result.before,
      after: { content: result.section.content, settings: result.section.settings },
      metadata: { email, pageId: id, storedOnPageId: result.storedOnPageId },
    });
    revalidatePublicContent();
    return { saved: true, sectionId: result.section.id, created: result.created };
  });
}
