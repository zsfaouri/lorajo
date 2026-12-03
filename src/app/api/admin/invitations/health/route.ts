import { isEncryptionReady } from "@/lib/invite-crypto";
import { inviteAdmin } from "@/lib/invite-api";
import { createSender } from "@/lib/invite-sender";
import { loadSettings } from "@/lib/invite-settings";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { siteUrl } from "@/lib/seo";

/**
 * Health panel (replaces the reference's storage diagnostics). Reports whether
 * the database tables exist, whether secrets can be encrypted, and which
 * integrations are configured. Booleans and counts only, no secret values.
 */
export async function GET() {
  return inviteAdmin(async ({ prisma }) => {
    const probe = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        return true;
      } catch {
        return false;
      }
    };
    const tables = {
      events: await probe(() => prisma.inviteEvent.count()),
      invitees: await probe(() => prisma.invitee.count()),
      templates: await probe(() => prisma.inviteTemplate.count()),
      messages: await probe(() => prisma.inviteMessage.count()),
      settings: await probe(() => prisma.inviteSettings.count()),
    };
    const tablesOk = Object.values(tables).every(Boolean);

    let messages = { ready: 0, sent: 0, failed: 0, queued: 0, sending: 0 };
    let lastInboundAt: string | null = null;
    let settings = null;
    if (tablesOk) {
      const groups = await prisma.inviteMessage.groupBy({ by: ["status"], _count: { _all: true } });
      for (const g of groups) messages[g.status.toLowerCase() as keyof typeof messages] = g._count._all;
      const last = await prisma.auditLog.findFirst({ where: { action: "WHATSAPP_RSVP" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
      lastInboundAt = last ? last.createdAt.toISOString() : null;
      settings = await loadSettings(prisma);
    } else {
      messages = { ready: 0, sent: 0, failed: 0, queued: 0, sending: 0 };
    }

    return {
      database: "ok",
      tables,
      tablesOk,
      encryptionReady: isEncryptionReady(),
      provider: settings?.provider ?? null,
      providerConfigured: settings ? createSender(settings).isConfigured() : false,
      secretsUnreadable: settings?.unreadable ?? [],
      driveConfigured: isGoogleDriveConfigured(),
      sheetsCredentials: Boolean((process.env.GOOGLE_DRIVE_CLIENT_EMAIL && process.env.GOOGLE_DRIVE_PRIVATE_KEY) || process.env.GOOGLE_API_KEY),
      siteUrl: siteUrl(),
      webhook: {
        verifyTokenSet: Boolean(settings?.verifyToken),
        appSecretSet: Boolean(settings?.appSecret),
        inboundSecretSet: Boolean(settings?.inboundSecret),
        lastInboundAt,
      },
      pcKeySet: settings?.pcKeySet ?? false,
      messages,
    };
  });
}
