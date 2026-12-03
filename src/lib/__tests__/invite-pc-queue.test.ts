import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PC_LEASE_MS, PC_MAX_ATTEMPTS, cancelQueue, claimMessages, queueMessages, recordReport, requeueFailed } from "@/lib/invite-pc";

/**
 * The queue of the PC sender against a real Postgres (PGlite, in process),
 * with the schema created by the real invitations.sql. The claim is one raw
 * UPDATE ... FOR UPDATE SKIP LOCKED statement, so it is run for real here
 * instead of being mocked. No live database is involved.
 */
const root = fileURLToPath(new URL("../../../", import.meta.url));
const FULL_SQL = readFileSync(`${root}invitations.sql`, "utf8");

type Where = Record<string, unknown>;

/** Just enough of the Prisma client for invite-pc.ts, translated to SQL. */
function pgPrisma(db: PGlite) {
  const cond = (where: Where, params: unknown[]) =>
    Object.entries(where)
      .map(([col, v]) => {
        if (v !== null && typeof v === "object" && !(v instanceof Date)) {
          const op = v as { in?: unknown[]; lt?: unknown; gte?: unknown };
          if (op.in) return `"${col}" IN (${op.in.map((x) => `$${params.push(x)}`).join(", ") || "NULL"})`;
          if ("lt" in op) return `"${col}" < $${params.push(op.lt)}`;
          if ("gte" in op) return `"${col}" >= $${params.push(op.gte)}`;
          throw new Error(`unsupported filter on ${col}`);
        }
        return `"${col}" = $${params.push(v)}`;
      })
      .join(" AND ");
  const updateMany =
    (table: string) =>
    async ({ where, data }: { where: Where; data: Where }) => {
      const params: unknown[] = [];
      const set = Object.entries(data)
        .map(([col, v]) => `"${col}" = $${params.push(v)}`)
        .join(", ");
      const r = await db.query(`UPDATE "${table}" SET ${set} WHERE ${cond(where, params)}`, params);
      return { count: r.affectedRows ?? 0 };
    };
  return {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.reduce((acc, s, i) => acc + s + (i < values.length ? `$${i + 1}` : ""), "");
      return (await db.query(sql, values)).rows;
    },
    inviteEvent: {
      findUnique: async ({ where }: { where: { id: string } }) => (await db.query(`SELECT "id", "status" FROM "InviteEvent" WHERE "id" = $1`, [where.id])).rows[0] ?? null,
    },
    invitee: { update: async ({ where, data }: { where: Where; data: Where }) => updateMany("Invitee")({ where, data }) },
    inviteMessage: {
      updateMany: updateMany("InviteMessage"),
      update: async ({ where, data }: { where: Where; data: Where }) => updateMany("InviteMessage")({ where, data }),
      findUnique: async ({ where }: { where: { id: string } }) => (await db.query(`SELECT "inviteeId" FROM "InviteMessage" WHERE "id" = $1`, [where.id])).rows[0] ?? null,
      findMany: async ({ where }: { where: { id: { in: string[] }; status: string } }) => {
        const r = await db.query<{ id: string; body: string; queuedAt: Date | null; name: string; phone: string | null; token: string; cardEnabled: boolean | null; templateId: string | null }>(
          `SELECT m."id", m."body", m."queuedAt", m."templateId", i."name", i."phone", i."token", t."cardEnabled"
           FROM "InviteMessage" m JOIN "Invitee" i ON i."id" = m."inviteeId" LEFT JOIN "InviteTemplate" t ON t."id" = m."templateId"
           WHERE m."id" = ANY($1) AND m."status" = $2::"InviteMessageStatus" ORDER BY m."queuedAt" ASC, m."id" ASC`,
          [where.id.in, where.status],
        );
        return r.rows.map((row) => ({
          id: row.id,
          body: row.body,
          queuedAt: row.queuedAt,
          invitee: { name: row.name, phone: row.phone, token: row.token },
          template: row.templateId ? { cardEnabled: row.cardEnabled === true } : null,
        }));
      },
    },
  } as unknown as PrismaClient;
}

let db: PGlite;
let prisma: PrismaClient;
const NOW = Date.parse("2026-12-03T10:00:00.000Z");
const BASE = "https://lorajo.org";

async function status(id: string) {
  const r = await db.query<{ status: string; attempts: number; error: string; provider: string; lease: string | null; recipientPhone: string; queued: boolean }>(
    `SELECT "status"::text AS status, "attempts", "error", "provider", "recipientPhone", "queuedAt" IS NOT NULL AS queued,
            CASE WHEN "leaseUntil" IS NULL THEN NULL ELSE to_char("leaseUntil", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS lease
     FROM "InviteMessage" WHERE "id" = $1`,
    [id],
  );
  return r.rows[0];
}

/** One guest with a message. `queuedSecondsAgo` orders the queue. */
async function seed(n: number, opts: { status?: string; queuedSecondsAgo?: number; leaseSecondsFromNow?: number; attempts?: number; event?: string; phone?: string | null; template?: string | null } = {}) {
  const id = `msg_${String(n).padStart(6, "0")}`;
  const inv = `inv_${String(n).padStart(6, "0")}`;
  const phone = opts.phone === undefined ? `9627900000${String(n).padStart(2, "0")}` : opts.phone;
  await db.query(`INSERT INTO "Invitee" ("id", "eventId", "name", "phone", "token", "updatedAt") VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`, [inv, opts.event ?? "event_open", `Guest ${n}`, phone, `token_guest_${String(n).padStart(8, "0")}`]);
  await db.query(
    `INSERT INTO "InviteMessage" ("id", "eventId", "inviteeId", "templateId", "body", "status", "queuedAt", "leaseUntil", "attempts")
     VALUES ($1, $2, $3, $4, $5, $6::"InviteMessageStatus", $7, $8, $9)`,
    [
      id,
      opts.event ?? "event_open",
      inv,
      opts.template === undefined ? null : opts.template,
      `Text for guest ${n}`,
      opts.status ?? "QUEUED",
      opts.queuedSecondsAgo === undefined ? null : new Date(NOW - opts.queuedSecondsAgo * 1000),
      opts.leaseSecondsFromNow === undefined ? null : new Date(NOW + opts.leaseSecondsFromNow * 1000),
      opts.attempts ?? 0,
    ],
  );
  return id;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE TYPE "Locale" AS ENUM ('EN', 'AR');`);
  await db.exec(FULL_SQL);
  prisma = pgPrisma(db);
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.exec(`DELETE FROM "InviteEvent"; DELETE FROM "InviteTemplate" WHERE "id" LIKE 'tpl_test%';`);
  await db.exec(`
    INSERT INTO "InviteEvent" ("id", "title", "status", "updatedAt") VALUES ('event_open', 'Open event', 'OPEN', CURRENT_TIMESTAMP), ('event_closed', 'Closed event', 'CLOSED', CURRENT_TIMESTAMP);
    INSERT INTO "InviteTemplate" ("id", "name", "language", "body", "cardEnabled", "updatedAt") VALUES ('tpl_test_card', 'With card', 'EN', 'x', true, CURRENT_TIMESTAMP), ('tpl_test_plain', 'No card', 'EN', 'x', false, CURRENT_TIMESTAMP);`);
});

describe("pull: claiming queued messages", () => {
  it("claims the oldest QUEUED messages first, marks them SENDING with a 120 s lease, and returns phone, text and card", async () => {
    const newest = await seed(1, { queuedSecondsAgo: 10, template: "tpl_test_card" });
    const oldest = await seed(2, { queuedSecondsAgo: 300, template: "tpl_test_plain" });
    const middle = await seed(3, { queuedSecondsAgo: 60 });

    const got = await claimMessages(prisma, 2, BASE, NOW);
    expect(got.map((m) => m.id)).toEqual([oldest, middle]);
    expect(got[0]).toEqual({ id: oldest, phone: "962790000002", text: "Text for guest 2", cardUrl: null }); // template without the card
    expect(got[1]).toEqual({ id: middle, phone: "962790000003", text: "Text for guest 3", cardUrl: `${BASE}/api/invite-card/token_guest_00000003` }); // no template: built-in card

    const row = await status(oldest);
    expect(row).toMatchObject({ status: "SENDING", attempts: 1, provider: "pc", recipientPhone: "962790000002" });
    expect(Date.parse(row.lease!) - NOW).toBe(PC_LEASE_MS);
    expect(PC_LEASE_MS).toBe(120_000);
    expect((await status(newest)).status).toBe("QUEUED"); // max was 2

    // The template with the card on gets the guest's card URL.
    const rest = await claimMessages(prisma, 5, BASE, NOW);
    expect(rest).toEqual([{ id: newest, phone: "962790000001", text: "Text for guest 1", cardUrl: `${BASE}/api/invite-card/token_guest_00000001` }]);
  });

  it("never hands out the same message twice: a second pull gets only what is left", async () => {
    for (let n = 1; n <= 5; n++) await seed(n, { queuedSecondsAgo: 100 - n });
    const a = await claimMessages(prisma, 3, BASE, NOW);
    const b = await claimMessages(prisma, 3, BASE, NOW + 1000);
    const c = await claimMessages(prisma, 3, BASE, NOW + 2000);
    expect(a).toHaveLength(3);
    expect(b).toHaveLength(2);
    expect(c).toHaveLength(0);
    expect(new Set([...a, ...b].map((m) => m.id)).size).toBe(5);
  });

  it("does not return SENT, READY or FAILED messages, nor messages of an event that is not Open", async () => {
    await seed(1, { status: "SENT", queuedSecondsAgo: 500 });
    await seed(2, { status: "READY" });
    await seed(3, { status: "FAILED", queuedSecondsAgo: 400 });
    const closed = await seed(4, { status: "QUEUED", queuedSecondsAgo: 300, event: "event_closed" });
    const ok = await seed(5, { status: "QUEUED", queuedSecondsAgo: 5 });
    const got = await claimMessages(prisma, 5, BASE, NOW);
    expect(got.map((m) => m.id)).toEqual([ok]);
    expect((await status(closed)).status).toBe("QUEUED");
    expect((await status("msg_000001")).status).toBe("SENT");
  });

  it("reclaims a SENDING message whose lease has passed, and leaves one whose lease is still running", async () => {
    const expired = await seed(1, { status: "SENDING", queuedSecondsAgo: 600, leaseSecondsFromNow: -1, attempts: 1 });
    const running = await seed(2, { status: "SENDING", queuedSecondsAgo: 500, leaseSecondsFromNow: 60, attempts: 1 });
    const got = await claimMessages(prisma, 5, BASE, NOW);
    expect(got.map((m) => m.id)).toEqual([expired]);
    expect(await status(expired)).toMatchObject({ status: "SENDING", attempts: 2 });
    expect(Date.parse((await status(expired)).lease!) - NOW).toBe(PC_LEASE_MS);
    expect(await status(running)).toMatchObject({ status: "SENDING", attempts: 1 });
  });

  it("a claim that expired too often is marked FAILED instead of being sent a further time", async () => {
    const worn = await seed(1, { status: "SENDING", queuedSecondsAgo: 600, leaseSecondsFromNow: -1, attempts: PC_MAX_ATTEMPTS });
    expect(await claimMessages(prisma, 5, BASE, NOW)).toEqual([]);
    const row = await status(worn);
    expect(row.status).toBe("FAILED");
    expect(row.error).toMatch(/did not confirm/);
    expect(row.lease).toBeNull();
  });

  it("a guest without a phone number is failed, not handed out", async () => {
    const id = await seed(1, { queuedSecondsAgo: 5, phone: null });
    expect(await claimMessages(prisma, 5, BASE, NOW)).toEqual([]);
    expect(await status(id)).toMatchObject({ status: "FAILED", error: "Guest has no phone number" });
  });
});

describe("queue, cancel, report on the same database", () => {
  it("queueMessages moves READY and FAILED to QUEUED and leaves SENT, QUEUED and SENDING alone", async () => {
    const ready = await seed(1, { status: "READY" });
    const failed = await seed(2, { status: "FAILED" });
    const sent = await seed(3, { status: "SENT" });
    const sending = await seed(4, { status: "SENDING", leaseSecondsFromNow: 60 });
    const r = await queueMessages(prisma, "event_open", [ready, failed, sent, sending], NOW);
    expect(r).toEqual({ queued: 2, skipped: 2 });
    expect(await status(ready)).toMatchObject({ status: "QUEUED", queued: true, provider: "pc" });
    expect(await status(failed)).toMatchObject({ status: "QUEUED", error: "" });
    expect((await status(sent)).status).toBe("SENT");
    expect((await status(sending)).status).toBe("SENDING");
  });

  it("queueMessages refuses an event that is not Open and an unknown event", async () => {
    const m = await seed(1, { status: "READY", event: "event_closed" });
    await expect(queueMessages(prisma, "event_closed", [m], NOW)).rejects.toMatchObject({ status: 409 });
    await expect(queueMessages(prisma, "event_missing", [m], NOW)).rejects.toMatchObject({ status: 404 });
    expect((await status(m)).status).toBe("READY");
  });

  it("requeueFailed queues every FAILED message of the event; cancelQueue returns QUEUED to READY only", async () => {
    const failed = await seed(1, { status: "FAILED" });
    const sending = await seed(2, { status: "SENDING", queuedSecondsAgo: 30, leaseSecondsFromNow: 60 });
    expect(await requeueFailed(prisma, "event_open", NOW)).toEqual({ queued: 1 });
    expect((await status(failed)).status).toBe("QUEUED");
    expect(await cancelQueue(prisma, "event_open")).toEqual({ cancelled: 1 });
    expect(await status(failed)).toMatchObject({ status: "READY", queued: false });
    expect((await status(sending)).status).toBe("SENDING"); // already picked up by the PC
  });

  it("report: SENDING becomes SENT and the guest is marked as sent by WhatsApp; a second report is refused", async () => {
    const id = await seed(1, { queuedSecondsAgo: 5 });
    await claimMessages(prisma, 1, BASE, NOW);
    expect(await recordReport(prisma, { id, ok: true, providerMessageId: "wamid.1", error: "" }, NOW + 5000)).toBe(true);
    expect(await status(id)).toMatchObject({ status: "SENT", lease: null });
    const guest = (await db.query<{ sentVia: string; sent: boolean }>(`SELECT "sentVia"::text AS "sentVia", "sentAt" IS NOT NULL AS sent FROM "Invitee" WHERE "id" = 'inv_000001'`)).rows[0];
    expect(guest).toEqual({ sentVia: "WHATSAPP", sent: true });
    expect(await recordReport(prisma, { id, ok: true, providerMessageId: "wamid.2", error: "" }, NOW + 6000)).toBe(false);
    expect(await recordReport(prisma, { id, ok: false, providerMessageId: "", error: "late" }, NOW + 6000)).toBe(false);
    expect((await status(id)).status).toBe("SENT");
  });

  it("report: a failure is stored with a redacted error, and ids that are not SENDING change nothing", async () => {
    const id = await seed(1, { queuedSecondsAgo: 5 });
    const queued = await seed(2, { queuedSecondsAgo: 1 });
    await claimMessages(prisma, 1, BASE, NOW);
    expect(await recordReport(prisma, { id: queued, ok: true, providerMessageId: "", error: "" }, NOW)).toBe(false); // still QUEUED
    expect(await recordReport(prisma, { id: "msg_unknown", ok: false, providerMessageId: "", error: "x" }, NOW)).toBe(false);
    expect(await recordReport(prisma, { id, ok: false, providerMessageId: "", error: "Failed with Bearer abc.DEF-123 and token=topsecret" }, NOW)).toBe(true);
    const row = await status(id);
    expect(row.status).toBe("FAILED");
    expect(row.error).toBe("Failed with Bearer [redacted] and token=[redacted]");
    expect((await status(queued)).status).toBe("QUEUED");
  });
});
