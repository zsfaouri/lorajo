import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { inviteAdmin, parseChannel, parseIdList, readJsonObject } from "@/lib/invite-api";

const BULK_CONFIRM_PHRASE = "SEND SELECTED";

/**
 * POST { inviteeIds: string[], via: WHATSAPP|EMAIL|MANUAL, confirm?: string }
 * Records that an invitation was sent (it never sends anything). More than one
 * invitee requires confirm === "SEND SELECTED".
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    const body = await readJsonObject(req);
    const ids = parseIdList(body.inviteeIds, "inviteeIds");
    const via = parseChannel(body.via);
    if (ids.length > 1 && body.confirm !== BULK_CONFIRM_PHRASE) {
      throw new ApiError(400, `Type ${BULK_CONFIRM_PHRASE} to confirm marking several guests as sent`);
    }
    const { count } = await prisma.invitee.updateMany({
      where: { id: { in: ids } },
      data: { sentAt: new Date(), sentVia: via },
    });
    await logAudit(prisma, { action: "MARK_SENT", entity: "Invitee", metadata: { email, via, requested: ids.length, updated: count } });
    return { updated: count };
  });
}
