import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { inviteAdmin, readJsonObject, str } from "@/lib/invite-api";
import { detectTabs } from "@/lib/invite-sheets";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

/**
 * POST { sheetUrl } -> { sheetId, mode, tabs: [{ name, gid, rowCount, contactCount, preview }], headers }
 * Nothing is imported and nothing is selected here.
 */
export async function POST(req: NextRequest) {
  return inviteAdmin(async ({ email }) => {
    if (!rateLimit(`invite:sheets:${email}`, 20, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const body = await readJsonObject(req, 5_000);
    const sheetUrl = str(body, "sheetUrl", { max: 500, required: true, label: "Sheet URL" }) as string;
    return detectTabs(sheetUrl);
  });
}
