import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { inviteAdmin, readJsonObject } from "@/lib/invite-api";
import { buildSettingsPatch, loadSettings, parseSettingsUpdate, publicSettings } from "@/lib/invite-settings";
import { rateLimit } from "@/lib/rate-limit";

/**
 * GET: provider configuration for the settings screen. Secrets are NEVER
 * returned: only "set" booleans and a masked hint (last 4 characters, and only
 * for long secrets).
 */
export async function GET() {
  return inviteAdmin(async ({ prisma }) => publicSettings(await loadSettings(prisma)));
}

/**
 * PUT: partial update. Secret fields are write-only: omit or send an empty
 * string to keep the stored value, send a value to replace it, or list the
 * name in `clearSecrets` to remove it. Secrets are encrypted before storing.
 */
export async function PUT(req: NextRequest) {
  return inviteAdmin(async ({ prisma, email }) => {
    if (!rateLimit(`invite:settings:${email}`, 30, 60_000)) throw new ApiError(429, "Too many requests. Please wait a moment.");
    const update = parseSettingsUpdate(await readJsonObject(req, 20_000));
    const patch = buildSettingsPatch(update);
    await prisma.inviteSettings.upsert({ where: { id: "main" }, create: { id: "main", ...patch }, update: patch });
    // Audit the field names only, never values.
    await logAudit(prisma, {
      action: "UPDATE",
      entity: "InviteSettings",
      entityId: "main",
      metadata: { email, fields: Object.keys(update.plain), secretsSet: Object.keys(update.secrets), secretsCleared: update.clear },
    });
    return publicSettings(await loadSettings(prisma));
  });
}
