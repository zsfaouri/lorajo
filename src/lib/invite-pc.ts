/**
 * The PC sender: a small app on the owner's PC keeps the WhatsApp Web session
 * and PULLS queued invitations from this site over HTTPS. Nothing ever calls
 * the PC, so it needs no server, no tunnel and no address.
 *
 *  - The PC proves itself with a random key. Only the SHA-256 of the key is
 *    stored (InviteSettings.agentKeyHash); the key is shown once in the admin.
 *  - Messages go READY -> QUEUED (admin pressed Send) -> SENDING (claimed by a
 *    PC, with a lease) -> SENT or FAILED (reported by the PC).
 *  - Nothing here logs the key, a phone number or a message text.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@prisma/client";

import { ApiError } from "@/lib/api-helpers";
import { safeProviderError } from "@/lib/invite-redact";

/** The PC sender counts as online when its last heartbeat is at most this old. */
export const PC_ONLINE_MS = 30_000;
/** How long a PC may keep a claimed message before it is handed out again. */
export const PC_LEASE_MS = 120_000;
export const PC_MAX_PULL = 5;
/** A message whose claim expired this many times is marked FAILED instead of being handed out again. */
export const PC_MAX_ATTEMPTS = 3;
export const PC_AGENT_STATES = ["starting", "qr", "ready", "disconnected"] as const;
export type PcAgentState = (typeof PC_AGENT_STATES)[number];

/* ------------------------------- key ------------------------------- */

/** 32 random bytes as base64url (43 characters). */
export function generatePcKey(): string {
  return randomBytes(32).toString("base64url");
}

export function hashPcKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

const HASH_RE = /^[0-9a-f]{64}$/;

/** Constant-time check of a presented key against the stored SHA-256. An empty or malformed stored hash never matches. */
export function pcKeyMatches(presented: string, storedHash: string): boolean {
  const given = createHash("sha256").update(presented, "utf8").digest();
  const valid = HASH_RE.test(storedHash);
  // Always compare 32 bytes against 32 bytes, also when no key is set.
  const stored = valid ? Buffer.from(storedHash, "hex") : Buffer.alloc(32);
  const equal = timingSafeEqual(given, stored);
  return valid && presented.length > 0 && equal;
}

/** The key from "Authorization: Bearer <key>", or "" when the header is missing or not a plausible key. */
export function bearerKey(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return "";
  const key = header.slice(7).trim();
  return /^[A-Za-z0-9_-]{20,200}$/.test(key) ? key : "";
}

export type PcSettingsRow = { provider: string; agentKeyHash: string } | null;

/** Loads the settings row and checks the request's key. Returns the row only for the right key. */
export async function authenticatePcAgent(prisma: PrismaClient, request: Request): Promise<NonNullable<PcSettingsRow> | null> {
  const key = bearerKey(request);
  const row = (await prisma.inviteSettings.findUnique({ where: { id: "main" }, select: { provider: true, agentKeyHash: true } })) as PcSettingsRow;
  const ok = pcKeyMatches(key, row?.agentKeyHash ?? "");
  return ok && row ? row : null;
}

/* ------------------------------ status ------------------------------ */

export type PcAgentInfo = {
  online: boolean;
  /** starting | qr | ready | disconnected, or '' when the PC sender never connected. */
  state: string;
  phone: string;
  name: string;
  version: string;
  seenAt: string | null;
};

type AgentColumns = { agentSeenAt?: unknown; agentState?: unknown; agentPhone?: unknown; agentName?: unknown; agentVersion?: unknown } | null | undefined;

const text = (v: unknown) => (typeof v === "string" ? v : "");

export function pcAgentInfo(row: AgentColumns, now: number = Date.now()): PcAgentInfo {
  const seen = row?.agentSeenAt instanceof Date ? row.agentSeenAt : typeof row?.agentSeenAt === "string" ? new Date(row.agentSeenAt) : null;
  const seenMs = seen && !Number.isNaN(seen.getTime()) ? seen.getTime() : null;
  return {
    online: seenMs !== null && now - seenMs <= PC_ONLINE_MS && now - seenMs >= -PC_ONLINE_MS,
    state: text(row?.agentState),
    phone: text(row?.agentPhone),
    name: text(row?.agentName),
    version: text(row?.agentVersion),
    seenAt: seenMs !== null ? new Date(seenMs).toISOString() : null,
  };
}

/* ----------------------------- heartbeat ----------------------------- */

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export type Heartbeat = { state: PcAgentState; phone: string; name: string; version: string };

/** Explicit field picking: anything else in the body is ignored. */
export function parseHeartbeat(body: Record<string, unknown>): Heartbeat {
  const state = body.state;
  if (typeof state !== "string" || !(PC_AGENT_STATES as readonly string[]).includes(state)) throw new ApiError(400, "state is invalid");
  const phone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "").slice(0, 20) : "";
  const version = clean(body.version, 20).replace(/[^\w.-]/g, "");
  return { state: state as PcAgentState, phone, name: clean(body.name, 80), version };
}

export async function recordHeartbeat(prisma: PrismaClient, hb: Heartbeat, now: number = Date.now()): Promise<{ queued: number }> {
  const data = {
    agentSeenAt: new Date(now),
    agentState: hb.state,
    // The number is only known (and only kept) while WhatsApp is connected.
    agentPhone: hb.state === "ready" ? hb.phone : "",
    agentName: hb.state === "ready" ? hb.name : "",
    agentVersion: hb.version,
  };
  await prisma.inviteSettings.update({ where: { id: "main" }, data });
  const queued = await prisma.inviteMessage.count({ where: { status: "QUEUED" } });
  return { queued };
}

/* ------------------------------- queue ------------------------------- */

export type QueueSummary = { queued: number; skipped: number };

/**
 * Puts READY and FAILED messages of an event in the queue for the PC sender.
 * SENT, QUEUED and SENDING messages are left alone (counted as skipped).
 */
export async function queueMessages(prisma: PrismaClient, eventId: string, messageIds: string[], now: number = Date.now()): Promise<QueueSummary> {
  const event = await prisma.inviteEvent.findUnique({ where: { id: eventId }, select: { id: true, status: true } });
  if (!event) throw new ApiError(404, "Not found");
  if (event.status !== "OPEN") throw new ApiError(409, "Set the event to Open before sending. Guests cannot answer a draft or closed event.");
  const { count } = await prisma.inviteMessage.updateMany({
    where: { id: { in: messageIds }, eventId, status: { in: ["READY", "FAILED"] } },
    data: { status: "QUEUED", queuedAt: new Date(now), leaseUntil: null, error: "", provider: "pc" },
  });
  return { queued: count, skipped: messageIds.length - count };
}

/** "Retry failed" with the PC sender: every FAILED message of the event goes back in the queue. */
export async function requeueFailed(prisma: PrismaClient, eventId: string, now: number = Date.now()): Promise<{ queued: number }> {
  const event = await prisma.inviteEvent.findUnique({ where: { id: eventId }, select: { id: true, status: true } });
  if (!event) throw new ApiError(404, "Not found");
  if (event.status !== "OPEN") throw new ApiError(409, "Set the event to Open before sending. Guests cannot answer a draft or closed event.");
  const { count } = await prisma.inviteMessage.updateMany({
    where: { eventId, status: "FAILED" },
    data: { status: "QUEUED", queuedAt: new Date(now), leaseUntil: null, error: "", provider: "pc" },
  });
  return { queued: count };
}

/** "Cancel queue": QUEUED messages of the event go back to READY. A message a PC already claimed (SENDING) is not touched. */
export async function cancelQueue(prisma: PrismaClient, eventId: string): Promise<{ cancelled: number }> {
  const { count } = await prisma.inviteMessage.updateMany({
    where: { eventId, status: "QUEUED" },
    data: { status: "READY", queuedAt: null, leaseUntil: null },
  });
  return { cancelled: count };
}

/* -------------------------------- pull -------------------------------- */

export function parsePullMax(body: Record<string, unknown>): number {
  const raw = body.max;
  if (raw === undefined || raw === null) return 1;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) throw new ApiError(400, "max is invalid");
  return Math.min(raw, PC_MAX_PULL);
}

export type PulledMessage = { id: string; phone: string; text: string; cardUrl: string | null };

type Claimed = { id: string };

/** "2026-12-03 10:00:00.000": a UTC instant as Postgres timestamp text (no zone). */
export function sqlTimestamp(d: Date): string {
  return d.toISOString().replace("T", " ").replace("Z", "");
}

/**
 * Claims up to `max` messages for one PC: the oldest QUEUED first, and SENDING
 * messages whose lease has passed. One statement with FOR UPDATE SKIP LOCKED,
 * so two PCs polling at the same moment never get the same message. Only
 * messages of OPEN events are handed out.
 */
export async function claimMessages(prisma: PrismaClient, max: number, baseUrl: string, now: number = Date.now()): Promise<PulledMessage[]> {
  const at = new Date(now);
  const lease = new Date(now + PC_LEASE_MS);

  // A claim that expired too often is not sent a further time: the PC may have sent it without being able to say so.
  await prisma.inviteMessage.updateMany({
    where: { status: "SENDING", leaseUntil: { lt: at }, attempts: { gte: PC_MAX_ATTEMPTS } },
    data: { status: "FAILED", leaseUntil: null, error: "The PC sender did not confirm this message. Check the chat on the phone before sending it again." },
  });

  // Timestamps go in as text with an explicit cast: the columns are TIMESTAMP(3) holding UTC (as Prisma
  // writes them), so no session time zone can shift them.
  const atSql = sqlTimestamp(at);
  const leaseSql = sqlTimestamp(lease);
  const claimed = await prisma.$queryRaw<Claimed[]>`
    UPDATE "InviteMessage" AS m
    SET "status" = 'SENDING'::"InviteMessageStatus",
        "leaseUntil" = ${leaseSql}::timestamp(3),
        "attempts" = m."attempts" + 1,
        "provider" = 'pc',
        "error" = '',
        "updatedAt" = ${atSql}::timestamp(3)
    WHERE m."id" IN (
      SELECT q."id"
      FROM "InviteMessage" AS q
      JOIN "InviteEvent" AS e ON e."id" = q."eventId"
      WHERE e."status" = 'OPEN'::"InviteStatus"
        AND (
          q."status" = 'QUEUED'::"InviteMessageStatus"
          OR (q."status" = 'SENDING'::"InviteMessageStatus" AND q."leaseUntil" < ${atSql}::timestamp(3))
        )
      ORDER BY q."queuedAt" ASC NULLS FIRST, q."id" ASC
      LIMIT ${max}
      FOR UPDATE OF q SKIP LOCKED
    )
    RETURNING m."id"`;
  if (claimed.length === 0) return [];

  const rows = await prisma.inviteMessage.findMany({
    where: { id: { in: claimed.map((c) => c.id) }, status: "SENDING" },
    select: {
      id: true,
      body: true,
      queuedAt: true,
      invitee: { select: { name: true, phone: true, token: true } },
      template: { select: { cardEnabled: true } },
    },
    orderBy: [{ queuedAt: "asc" }, { id: "asc" }],
  });

  const out: PulledMessage[] = [];
  for (const m of rows) {
    const phone = (m.invitee.phone ?? "").replace(/\D/g, "");
    if (!phone) {
      await prisma.inviteMessage.updateMany({ where: { id: m.id, status: "SENDING" }, data: { status: "FAILED", leaseUntil: null, error: "Guest has no phone number" } });
      continue;
    }
    // Snapshot of who this message goes to, written before the PC sends it (same as the direct send path).
    await prisma.inviteMessage.update({ where: { id: m.id }, data: { recipientName: m.invitee.name, recipientPhone: m.invitee.phone ?? "", recipientSnapshotAt: at } });
    // The guest's own card is the image when the template has the card on, and with the built-in wording (no template).
    const withCard = !m.template || m.template.cardEnabled;
    out.push({ id: m.id, phone, text: m.body, cardUrl: withCard ? `${baseUrl.replace(/\/+$/, "")}/api/invite-card/${m.invitee.token}` : null });
  }
  return out;
}

/* ------------------------------- report ------------------------------- */

export type Report = { id: string; ok: boolean; providerMessageId: string; error: string };

export function parseReport(body: Record<string, unknown>): Report {
  const id = body.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) throw new ApiError(400, "id is invalid");
  if (typeof body.ok !== "boolean") throw new ApiError(400, "ok must be true or false");
  const providerMessageId = typeof body.providerMessageId === "string" ? body.providerMessageId.replace(/[\u0000-\u001F\u007F]+/g, "").slice(0, 200) : "";
  const error = typeof body.error === "string" ? body.error.slice(0, 500) : "";
  return { id, ok: body.ok, providerMessageId, error };
}

/**
 * Records what the PC did with a claimed message. Only a message that is
 * SENDING right now is accepted; anything else (unknown id, already SENT,
 * cancelled, never claimed) changes nothing and returns false.
 */
export async function recordReport(prisma: PrismaClient, report: Report, now: number = Date.now()): Promise<boolean> {
  if (!report.ok) {
    const { count } = await prisma.inviteMessage.updateMany({
      where: { id: report.id, status: "SENDING" },
      data: { status: "FAILED", leaseUntil: null, error: safeProviderError(report.error, [], "Send failed") },
    });
    return count === 1;
  }
  const at = new Date(now);
  const { count } = await prisma.inviteMessage.updateMany({
    where: { id: report.id, status: "SENDING" },
    data: { status: "SENT", error: "", leaseUntil: null, providerMessageId: report.providerMessageId, sentAt: at },
  });
  if (count !== 1) return false;
  const message = await prisma.inviteMessage.findUnique({ where: { id: report.id }, select: { inviteeId: true } });
  if (message) await prisma.invitee.update({ where: { id: message.inviteeId }, data: { sentAt: at, sentVia: "WHATSAPP" } });
  return true;
}

/* ------------------------------ inbound ------------------------------ */

export function parseInbound(body: Record<string, unknown>): { phone: string; text: string } {
  const phone = typeof body.phone === "string" ? body.phone.replace(/@c\.us$/i, "").trim() : "";
  const message = typeof body.text === "string" ? body.text : "";
  if (!phone || phone.length > 40 || !/^\+?[\d\s()-]+$/.test(phone)) throw new ApiError(400, "phone is invalid");
  if (!message || message.length > 500) throw new ApiError(400, "text is invalid");
  return { phone, text: message };
}
