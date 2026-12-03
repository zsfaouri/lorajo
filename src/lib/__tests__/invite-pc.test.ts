import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PC_ONLINE_MS, bearerKey, generatePcKey, hashPcKey, parseHeartbeat, parseInbound, parsePullMax, parseReport, pcAgentInfo, pcKeyMatches } from "@/lib/invite-pc";
import { createSender } from "@/lib/invite-sender";
import { maxBatchFor } from "@/lib/invite-send";
import { PROVIDERS, publicSettings, resolveSettings } from "@/lib/invite-settings";

const h = vi.hoisted(() => ({
  session: null as { email: string; version: string } | null,
  prisma: {} as Record<string, unknown>,
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => h.session }));
vi.mock("@/lib/session", () => ({ tokenVersionFor: async () => "v1" }));
vi.mock("@/lib/prisma", () => ({ requirePrisma: () => h.prisma, getPrisma: () => h.prisma }));

const KEY = "pc-key-0123456789abcdefghijklmnopqrstuvwxyzABCDE";
const SESSION = { email: "admin@example.org", version: "v1" };
let n = 0;
const ip = () => ({ "x-forwarded-for": `10.8.${Math.floor(++n / 250)}.${n % 250}` });
const adminPost = (body: unknown) => new NextRequest("http://x/api/admin/x", { method: "POST", headers: { "content-type": "application/json", ...ip() }, body: JSON.stringify(body) });
const agentPost = (body: unknown, key: string | null = KEY, headers: Record<string, string> = {}) =>
  new Request("http://x/api/pc-sender/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...ip(), ...(key === null ? {} : { authorization: `Bearer ${key}` }), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

type Mock = ReturnType<typeof vi.fn>;
type Db = {
  adminUser: { findUnique: Mock };
  auditLog: { create: Mock; findFirst: Mock };
  inviteSettings: { findUnique: Mock; upsert: Mock; update: Mock; count: Mock };
  inviteEvent: { findUnique: Mock; updateMany: Mock };
  inviteMessage: { updateMany: Mock; findMany: Mock; findUnique: Mock; update: Mock; count: Mock; createMany: Mock };
  invitee: { findMany: Mock; update: Mock };
  inviteTemplate: { findMany: Mock };
  $queryRaw: Mock;
};

/** A settings row as the database holds it. `key: null` = no PC key was ever created. */
const settingsRow = (over: Record<string, unknown> = {}, key: string | null = KEY) => ({ id: "main", provider: "pc", agentKeyHash: key ? hashPcKey(key) : "", agentSeenAt: null, agentState: "", agentPhone: "", agentName: "", agentVersion: "", ...over });

function db(row: Record<string, unknown> | null = settingsRow()): Db {
  return {
    adminUser: { findUnique: vi.fn().mockResolvedValue({ passwordHash: "x" }) },
    auditLog: { create: vi.fn().mockResolvedValue({}), findFirst: vi.fn().mockResolvedValue(null) },
    inviteSettings: { findUnique: vi.fn().mockResolvedValue(row), upsert: vi.fn().mockResolvedValue({}), update: vi.fn().mockResolvedValue({}), count: vi.fn().mockResolvedValue(1) },
    inviteEvent: { findUnique: vi.fn().mockResolvedValue({ id: "event_000001", status: "OPEN" }), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    inviteMessage: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({ inviteeId: "invitee_000001" }),
      update: vi.fn().mockResolvedValue({}),
      count: vi.fn().mockResolvedValue(0),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    invitee: { findMany: vi.fn().mockResolvedValue([]), update: vi.fn().mockResolvedValue({}) },
    inviteTemplate: { findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
}
const withDb = (d: Db) => {
  h.prisma = d as unknown as Record<string, unknown>;
  return d;
};

let errorSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.session = SESSION;
  withDb(db());
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  // Nothing in these flows may write the key to the server log.
  const logged = JSON.stringify([...errorSpy.mock.calls, ...logSpy.mock.calls]);
  expect(logged).not.toContain(KEY);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/* ------------------------------------------------------------------ */

describe("PC key helpers", () => {
  it("the key is 32 random bytes as base64url and only its SHA-256 is comparable", () => {
    const a = generatePcKey();
    const b = generatePcKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(hashPcKey(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(pcKeyMatches(a, hashPcKey(a))).toBe(true);
    expect(pcKeyMatches(b, hashPcKey(a))).toBe(false);
  });
  it("no key set never matches, not even an empty key or the hash itself", () => {
    expect(pcKeyMatches("", "")).toBe(false);
    expect(pcKeyMatches(KEY, "")).toBe(false);
    expect(pcKeyMatches("", hashPcKey(""))).toBe(false);
    expect(pcKeyMatches(hashPcKey(KEY), hashPcKey(KEY))).toBe(false);
    expect(pcKeyMatches(KEY, "not-a-hash")).toBe(false);
  });
  it("reads the key only from a well-formed Bearer header", () => {
    const req = (v?: string) => new Request("http://x", { headers: v ? { authorization: v } : {} });
    expect(bearerKey(req(`Bearer ${KEY}`))).toBe(KEY);
    expect(bearerKey(req())).toBe("");
    expect(bearerKey(req(`Basic ${KEY}`))).toBe("");
    expect(bearerKey(req("Bearer short"))).toBe("");
    expect(bearerKey(req(`Bearer ${"a".repeat(300)}`))).toBe("");
    expect(bearerKey(req("Bearer has spaces in the key value 123"))).toBe("");
  });
  it("'pc' is a provider and its batch is the queue batch", () => {
    expect(PROVIDERS).toContain("pc");
    expect(maxBatchFor("pc")).toBe(200);
  });
});

describe("POST /api/admin/invitations/pc-key", () => {
  const load = async () => (await import("@/app/api/admin/invitations/pc-key/route")).POST;

  it("stores only the SHA-256 of the key, returns the key once, and audits without it", async () => {
    const d = withDb(db(null));
    const res = await (await load())(adminPost({}));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { key, pcKeySet } = (await res.json()) as { key: string; pcKeySet: boolean };
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pcKeySet).toBe(true);

    const stored = d.inviteSettings.upsert.mock.calls[0][0];
    expect(stored.update.agentKeyHash).toBe(hashPcKey(key));
    expect(stored.create.agentKeyHash).toBe(hashPcKey(key));
    expect(JSON.stringify(stored)).not.toContain(key); // the key itself is never written
    expect(stored.update).not.toHaveProperty("provider"); // not selected unless asked
    expect(stored.update).toMatchObject({ agentSeenAt: null, agentState: "", agentPhone: "" }); // the old PC's heartbeat is cleared

    const audit = JSON.stringify(d.auditLog.create.mock.calls);
    expect(audit).toContain("PC_KEY_CREATED");
    expect(audit).not.toContain(key);
    expect(audit).not.toContain(hashPcKey(key));
  });

  it("calling it again rotates the key: a new hash replaces the old one", async () => {
    const d = withDb(db(settingsRow()));
    const POST = await load();
    const first = ((await (await POST(adminPost({}))).json()) as { key: string }).key;
    const second = ((await (await POST(adminPost({}))).json()) as { key: string }).key;
    expect(first).not.toBe(second);
    expect(d.inviteSettings.upsert.mock.calls[1][0].update.agentKeyHash).toBe(hashPcKey(second));
    expect(d.inviteSettings.upsert.mock.calls[1][0].update.agentKeyHash).not.toBe(hashPcKey(KEY));
  });

  it("activate: true also selects WhatsApp from this PC", async () => {
    const d = withDb(db(null));
    const res = await (await load())(adminPost({ activate: true }));
    expect(d.inviteSettings.upsert.mock.calls[0][0].update.provider).toBe("pc");
    expect(((await res.json()) as { provider: string }).provider).toBe("pc");
  });

  it("needs an admin session", async () => {
    h.session = null;
    const d = withDb(db(null));
    expect((await (await load())(adminPost({}))).status).toBe(401);
    expect(d.inviteSettings.upsert).not.toHaveBeenCalled();
  });

  it("the settings API says whether a key exists but never returns the key or its hash", async () => {
    withDb(db(settingsRow({ agentSeenAt: new Date(), agentState: "ready", agentPhone: "962791234567", agentName: "Office" })));
    const { GET } = await import("@/app/api/admin/invitations/settings/route");
    const text = await (await GET()).text();
    expect(text).not.toContain(hashPcKey(KEY));
    expect(text).not.toContain("agentKeyHash");
    const json = JSON.parse(text);
    expect(json.pcKeySet).toBe(true);
    expect(json.agent).toMatchObject({ online: true, state: "ready", phone: "962791234567", name: "Office" });
    expect(publicSettings(resolveSettings(null)).pcKeySet).toBe(false);
  });
});

describe("agent authentication (every /api/pc-sender route)", () => {
  const routes = ["heartbeat", "pull", "report", "inbound"] as const;
  const load = async (name: string) => ((await import(/* @vite-ignore */ `@/app/api/pc-sender/${name}/route`)) as { POST: (r: Request) => Promise<Response> }).POST;
  const body = { state: "ready", version: "1.0.0", id: "msg_000001", ok: true, phone: "962791234567", text: "yes" };

  for (const name of routes) {
    it(`${name}: a missing key, a wrong key and "no key was ever created" give the same 401 and touch nothing`, async () => {
      const POST = await load(name);
      const outcomes: string[] = [];
      for (const [row, key] of [
        [settingsRow(), null],
        [settingsRow(), "wrong-key-0123456789abcdefghijklmnopqrstuvwxyz"],
        [settingsRow({}, null), KEY],
        [settingsRow({}, null), null],
        [null, KEY],
        [settingsRow(), hashPcKey(KEY)], // the stored hash is not a credential
      ] as const) {
        const d = withDb(db(row));
        const res = await POST(agentPost(body, key));
        outcomes.push(`${res.status} ${await res.text()}`);
        expect(d.inviteSettings.update).not.toHaveBeenCalled();
        expect(d.inviteMessage.updateMany).not.toHaveBeenCalled();
        expect(d.$queryRaw).not.toHaveBeenCalled();
        expect(d.invitee.update).not.toHaveBeenCalled();
        expect(d.invitee.findMany).not.toHaveBeenCalled();
      }
      expect(new Set(outcomes)).toEqual(new Set(['401 {"error":"Unauthorized"}']));
    });
  }

  it("the right key is accepted; cookies play no part", async () => {
    h.session = null; // no admin session at all
    const d = withDb(db());
    const res = await (await load("heartbeat"))(agentPost({ state: "ready", phone: "+962 79 123 4567", name: "Office PC", version: "1.0.0" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(d.adminUser.findUnique).not.toHaveBeenCalled();
  });

  it("is rate limited per IP", async () => {
    const POST = await load("heartbeat");
    const fixed = { "x-forwarded-for": "10.99.99.99" };
    let last = 0;
    for (let i = 0; i < 241; i++) last = (await POST(agentPost({ state: "ready", version: "1" }, KEY, fixed))).status;
    expect(last).toBe(429);
  });

  it("rejects a body that is not a JSON object and an oversized body", async () => {
    const POST = await load("heartbeat");
    expect((await POST(agentPost("[1,2]"))).status).toBe(400);
    expect((await POST(agentPost("{not json"))).status).toBe(400);
    expect((await POST(agentPost(JSON.stringify({ state: "ready", pad: "x".repeat(20_000) })))).status).toBe(413);
  });
});

describe("POST /api/pc-sender/heartbeat and the online state", () => {
  const load = async () => (await import("@/app/api/pc-sender/heartbeat/route")).POST;

  it("updates only the agent fields, with cleaned values, and answers the queue size", async () => {
    const d = withDb(db());
    d.inviteMessage.count.mockResolvedValue(7);
    const res = await (await load())(agentPost({ state: "ready", phone: "+962 79 123 4567", name: "Office\u0000 <b>PC</b>", version: "1.0.0", agentKeyHash: "x", provider: "meta" }));
    expect(await res.json()).toEqual({ ok: true, queued: 7, active: true });
    const { where, data } = d.inviteSettings.update.mock.calls[0][0];
    expect(where).toEqual({ id: "main" });
    expect(Object.keys(data).sort()).toEqual(["agentName", "agentPhone", "agentSeenAt", "agentState", "agentVersion"]); // nothing else can be written
    expect(data).toMatchObject({ agentState: "ready", agentPhone: "962791234567", agentName: "Office b PC /b", agentVersion: "1.0.0" });
    expect(data.agentSeenAt).toBeInstanceOf(Date);
    expect(d.inviteMessage.count).toHaveBeenCalledWith({ where: { status: "QUEUED" } });
  });

  it("does not keep a phone number while WhatsApp is not connected, and says when another provider is selected", async () => {
    const d = withDb(db(settingsRow({ provider: "meta" })));
    const res = await (await load())(agentPost({ state: "qr", phone: "962791234567", name: "Office", version: "1.0.0" }));
    expect(await res.json()).toMatchObject({ ok: true, active: false });
    expect(d.inviteSettings.update.mock.calls[0][0].data).toMatchObject({ agentState: "qr", agentPhone: "", agentName: "" });
  });

  it("refuses an unknown state", async () => {
    const POST = await load();
    expect((await POST(agentPost({ state: "hacked", version: "1" }))).status).toBe(400);
    expect((await POST(agentPost({ version: "1" }))).status).toBe(400);
    expect(() => parseHeartbeat({ state: 5 })).toThrow();
  });

  it("online = seen within 30 seconds", () => {
    const now = Date.parse("2026-12-03T10:00:00Z");
    const seen = (agoMs: number) => pcAgentInfo({ agentSeenAt: new Date(now - agoMs), agentState: "ready", agentPhone: "962791234567", agentName: "Office", agentVersion: "1.0.0" }, now);
    expect(PC_ONLINE_MS).toBe(30_000);
    expect(seen(0).online).toBe(true);
    expect(seen(29_000).online).toBe(true);
    expect(seen(30_000).online).toBe(true);
    expect(seen(30_001).online).toBe(false);
    expect(seen(3_600_000)).toMatchObject({ online: false, state: "ready", phone: "962791234567", seenAt: new Date(now - 3_600_000).toISOString() });
    expect(pcAgentInfo(null, now)).toEqual({ online: false, state: "", phone: "", name: "", version: "", seenAt: null });
    expect(pcAgentInfo({ agentSeenAt: null, agentState: "ready" }, now).online).toBe(false);
  });

  it("the status the admin sees: no key, offline, waiting for the QR scan, ready", async () => {
    const status = (row: Record<string, unknown> | null) => createSender(resolveSettings(row)).status();
    expect(await status(settingsRow({}, null))).toMatchObject({ provider: "pc", configured: false, state: "missing-config", error: "Create a PC key first" });
    expect(await status(settingsRow())).toMatchObject({ configured: true, state: "offline" });
    expect(await status(settingsRow({ agentSeenAt: new Date(Date.now() - 60_000), agentState: "ready", agentPhone: "962791234567" }))).toMatchObject({ state: "offline", accountPhone: "" });
    expect(await status(settingsRow({ agentSeenAt: new Date(), agentState: "qr" }))).toMatchObject({ state: "qr", accountPhone: "" });
    expect(await status(settingsRow({ agentSeenAt: new Date(), agentState: "ready", agentPhone: "962791234567", agentName: "Office" }))).toMatchObject({ state: "ready", accountPhone: "962791234567", displayName: "Office", error: "", mode: "pc" });
    await expect(createSender(resolveSettings(settingsRow())).send({ phone: "962791234567", message: "x" })).rejects.toThrow(/queued/);
  });

  it("GET /api/admin/invitations/status carries pcKeySet and the live agent", async () => {
    withDb(db(settingsRow({ agentSeenAt: new Date(), agentState: "ready", agentPhone: "962791234567" })));
    const { GET } = await import("@/app/api/admin/invitations/status/route");
    const json = await (await GET()).json();
    expect(json).toMatchObject({ provider: "pc", state: "ready", accountPhone: "962791234567", pcKeySet: true, maxBatch: 200, agent: { online: true, state: "ready" } });
    expect(JSON.stringify(json)).not.toContain(hashPcKey(KEY));
  });
});

describe("POST /api/pc-sender/pull", () => {
  const load = async () => (await import("@/app/api/pc-sender/pull/route")).POST;
  const claimed = [
    { id: "msg_000001", body: "Text one", queuedAt: new Date(), invitee: { name: "Guest One", phone: "962791234567", token: "token_guest_00000001" }, template: { cardEnabled: true } },
    { id: "msg_000002", body: "Text two", queuedAt: new Date(), invitee: { name: "Guest Two", phone: "+962 79 765 4321", token: "token_guest_00000002" }, template: { cardEnabled: false } },
  ];

  it("refuses with 409 when the provider is not 'pc' and claims nothing", async () => {
    for (const provider of ["manual", "meta", "personal", "openwa"]) {
      const d = withDb(db(settingsRow({ provider })));
      const res = await (await load())(agentPost({ max: 3 }));
      expect(res.status).toBe(409);
      expect(d.$queryRaw).not.toHaveBeenCalled();
      expect(d.inviteMessage.updateMany).not.toHaveBeenCalled();
    }
  });

  it("claims with one UPDATE ... FOR UPDATE SKIP LOCKED statement and returns id, phone, text, cardUrl", async () => {
    const d = withDb(db());
    d.$queryRaw.mockResolvedValue([{ id: "msg_000001" }, { id: "msg_000002" }]);
    d.inviteMessage.findMany.mockResolvedValue(claimed);
    const res = await (await load())(agentPost({ max: 3 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      messages: [
        { id: "msg_000001", phone: "962791234567", text: "Text one", cardUrl: "https://lorajo.org/api/invite-card/token_guest_00000001" },
        { id: "msg_000002", phone: "962797654321", text: "Text two", cardUrl: null },
      ],
    });
    expect(d.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = d.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join("?");
    expect(sql).toMatch(/UPDATE "InviteMessage"/);
    expect(sql).toMatch(/'SENDING'::"InviteMessageStatus"/);
    expect(sql).toMatch(/q\."status" = 'QUEUED'::"InviteMessageStatus"/);
    expect(sql).toMatch(/q\."leaseUntil" < \?/); // expired leases are reclaimed
    expect(sql).toMatch(/ORDER BY q\."queuedAt" ASC/);
    expect(sql).toMatch(/FOR UPDATE OF q SKIP LOCKED/);
    expect(sql).toMatch(/RETURNING/);
    expect(values).toContain(3); // LIMIT
    // The recipient snapshot is written for each claimed message before the PC sends it.
    expect(d.inviteMessage.update).toHaveBeenCalledTimes(2);
    expect(d.inviteMessage.update.mock.calls[0][0]).toMatchObject({ where: { id: "msg_000001" }, data: { recipientName: "Guest One", recipientPhone: "962791234567" } });
  });

  it("respects max: default 1, at most 5, and refuses nonsense", async () => {
    const limitOf = async (body: unknown) => {
      const d = withDb(db());
      const res = await (await load())(agentPost(body));
      return res.status === 200 ? (d.$queryRaw.mock.calls[0] as unknown[]).slice(1).find((v) => typeof v === "number") : res.status;
    };
    expect(await limitOf({})).toBe(1);
    expect(await limitOf({ max: 2 })).toBe(2);
    expect(await limitOf({ max: 5 })).toBe(5);
    expect(await limitOf({ max: 500 })).toBe(5);
    expect(await limitOf({ max: 0 })).toBe(400);
    expect(await limitOf({ max: "3" })).toBe(400);
    expect(await limitOf({ max: 1.5 })).toBe(400);
    expect(parsePullMax({ max: 99 })).toBe(5);
  });

  it("returns an empty list when nothing waits", async () => {
    const d = withDb(db());
    expect(await (await (await load())(agentPost({ max: 3 }))).json()).toEqual({ ok: true, messages: [] });
    expect(d.inviteMessage.findMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/pc-sender/report", () => {
  const load = async () => (await import("@/app/api/pc-sender/report/route")).POST;

  it("ok: SENDING becomes SENT with sentAt, and the guest is marked sent by WhatsApp", async () => {
    const d = withDb(db());
    d.inviteMessage.updateMany.mockResolvedValue({ count: 1 });
    const res = await (await load())(agentPost({ id: "msg_000001", ok: true, providerMessageId: "true_962@c.us_ABC" }));
    expect(await res.json()).toEqual({ ok: true, status: "SENT" });
    const call = d.inviteMessage.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "msg_000001", status: "SENDING" });
    expect(call.data).toMatchObject({ status: "SENT", error: "", leaseUntil: null, providerMessageId: "true_962@c.us_ABC" });
    expect(call.data.sentAt).toBeInstanceOf(Date);
    const guest = d.invitee.update.mock.calls[0][0];
    expect(guest.where).toEqual({ id: "invitee_000001" });
    expect(guest.data).toMatchObject({ sentVia: "WHATSAPP" });
    expect(guest.data.sentAt).toBeInstanceOf(Date);
  });

  it("not ok: SENDING becomes FAILED with a redacted, shortened error and the guest is not marked", async () => {
    const d = withDb(db());
    d.inviteMessage.updateMany.mockResolvedValue({ count: 1 });
    const res = await (await load())(agentPost({ id: "msg_000001", ok: false, error: `This number is not on WhatsApp Bearer ${KEY} ${"z".repeat(600)}` }));
    expect(await res.json()).toEqual({ ok: true, status: "FAILED" });
    const call = d.inviteMessage.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "msg_000001", status: "SENDING" });
    expect(call.data.status).toBe("FAILED");
    expect(call.data.error).toContain("This number is not on WhatsApp");
    expect(call.data.error).toContain("Bearer [redacted]");
    expect(call.data.error).not.toContain(KEY);
    expect(call.data.error.length).toBeLessThanOrEqual(303);
    expect(d.invitee.update).not.toHaveBeenCalled();
  });

  it("rejects an id that is not SENDING right now with 409 and changes no guest", async () => {
    const d = withDb(db()); // updateMany matches nothing: unknown id, QUEUED, already SENT, cancelled
    for (const ok of [true, false]) {
      const res = await (await load())(agentPost({ id: "msg_000009", ok }));
      expect(res.status).toBe(409);
    }
    expect(d.invitee.update).not.toHaveBeenCalled();
    expect(d.inviteMessage.findUnique).not.toHaveBeenCalled();
  });

  it("validates the body", async () => {
    const POST = await load();
    expect((await POST(agentPost({ id: "x", ok: true }))).status).toBe(400);
    expect((await POST(agentPost({ id: "msg_000001" }))).status).toBe(400);
    expect((await POST(agentPost({ id: "msg_000001", ok: "yes" }))).status).toBe(400);
    expect((await POST(agentPost({ id: "../../etc/passwd", ok: true }))).status).toBe(400);
    expect(parseReport({ id: "msg_000001", ok: true, providerMessageId: "a".repeat(999), status: "SENT", eventId: "x" })).toEqual({ id: "msg_000001", ok: true, providerMessageId: "a".repeat(200), error: "" });
  });
});

describe("POST /api/pc-sender/inbound", () => {
  const load = async () => (await import("@/app/api/pc-sender/inbound/route")).POST;

  it("records YES and NO in English and Arabic for an exact phone match on an open event", async () => {
    for (const [text, answer] of [["Yes", "YES"], ["نعم", "YES"], ["no", "NO"], ["أعتذر", "NO"]] as const) {
      const d = withDb(db());
      d.invitee.findMany.mockResolvedValue([{ id: "invitee_000001", eventId: "event_000001" }]);
      const res = await (await load())(agentPost({ phone: "962791234567", text }));
      expect(await res.json()).toEqual({ ok: true, outcome: "updated" });
      expect(d.invitee.findMany.mock.calls[0][0].where).toEqual({ phone: "962791234567", event: { status: "OPEN" } });
      expect(d.invitee.update.mock.calls[0][0]).toMatchObject({ where: { id: "invitee_000001" }, data: { rsvp: answer } });
      const audit = JSON.stringify(d.auditLog.create.mock.calls);
      expect(audit).toContain('"source":"pc"');
      expect(audit).not.toContain("962791234567");
    }
  });

  it("changes nothing for other text, an unknown number, or a number invited to several open events", async () => {
    let d = withDb(db());
    expect(await (await (await load())(agentPost({ phone: "962791234567", text: "what time is it?" }))).json()).toEqual({ ok: true, outcome: "no_intent" });
    expect(d.invitee.findMany).not.toHaveBeenCalled();

    d = withDb(db());
    expect(await (await (await load())(agentPost({ phone: "962791234567", text: "yes" }))).json()).toEqual({ ok: true, outcome: "no_match" });
    expect(d.invitee.update).not.toHaveBeenCalled();

    d = withDb(db());
    d.invitee.findMany.mockResolvedValue([{ id: "a", eventId: "e1" }, { id: "b", eventId: "e2" }]);
    expect(await (await (await load())(agentPost({ phone: "962791234567", text: "yes" }))).json()).toEqual({ ok: true, outcome: "ambiguous" });
    expect(d.invitee.update).not.toHaveBeenCalled();
  });

  it("validates phone and text with length limits", async () => {
    const POST = await load();
    expect((await POST(agentPost({ phone: "962791234567" }))).status).toBe(400);
    expect((await POST(agentPost({ text: "yes" }))).status).toBe(400);
    expect((await POST(agentPost({ phone: "12345@g.us", text: "yes" }))).status).toBe(400);
    expect((await POST(agentPost({ phone: "9".repeat(60), text: "yes" }))).status).toBe(400);
    expect((await POST(agentPost({ phone: "962791234567", text: "y".repeat(501) }))).status).toBe(400);
    expect(parseInbound({ phone: "962791234567@c.us", text: "yes", extra: 1 })).toEqual({ phone: "962791234567", text: "yes" });
  });
});

describe("admin send flow with the PC sender", () => {
  const body = { eventId: "event_000001", confirm: "SEND SELECTED" };

  it("send queues instead of sending: READY and FAILED become QUEUED and no provider is called", async () => {
    const d = withDb(db());
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    d.inviteMessage.updateMany.mockResolvedValue({ count: 2 });
    const { POST } = await import("@/app/api/admin/invitations/send/route");
    const res = await POST(adminPost({ ...body, messageIds: ["msg_000001", "msg_000002", "msg_000003"] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0, failed: 0, skipped: 1, remaining: 0, remainingIds: [], results: [], queued: 2 });
    const call = d.inviteMessage.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: { in: ["msg_000001", "msg_000002", "msg_000003"] }, eventId: "event_000001", status: { in: ["READY", "FAILED"] } }); // SENT is skipped
    expect(call.data).toMatchObject({ status: "QUEUED", leaseUntil: null, error: "", provider: "pc" });
    expect(call.data.queuedAt).toBeInstanceOf(Date);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(d.inviteEvent.updateMany).not.toHaveBeenCalled(); // no send lock: nothing is sent from the server
    expect(d.invitee.update).not.toHaveBeenCalled();
    expect(JSON.stringify(d.auditLog.create.mock.calls)).toContain("QUEUE_MESSAGES");
    vi.unstubAllGlobals();
  });

  it("send still needs the SEND SELECTED confirmation, an open event and a PC key", async () => {
    const { POST } = await import("@/app/api/admin/invitations/send/route");
    let d = withDb(db());
    expect((await POST(adminPost({ eventId: "event_000001", messageIds: ["msg_000001"], confirm: "send" }))).status).toBe(400);
    expect(d.inviteMessage.updateMany).not.toHaveBeenCalled();

    d = withDb(db());
    d.inviteEvent.findUnique.mockResolvedValue({ id: "event_000001", status: "DRAFT" });
    expect((await POST(adminPost({ ...body, messageIds: ["msg_000001"] }))).status).toBe(409);
    expect(d.inviteMessage.updateMany).not.toHaveBeenCalled();

    d = withDb(db(settingsRow({}, null)));
    const res = await POST(adminPost({ ...body, messageIds: ["msg_000001"] }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/Create a PC key/);
    expect(d.inviteMessage.updateMany).not.toHaveBeenCalled();
  });

  it("retry failed re-queues the FAILED messages of the event", async () => {
    const d = withDb(db());
    d.inviteMessage.updateMany.mockResolvedValue({ count: 4 });
    const { POST } = await import("@/app/api/admin/invitations/retry-failed/route");
    const res = await POST(adminPost(body));
    expect(await res.json()).toMatchObject({ queued: 4, sent: 0, failed: 0, remainingFailed: 0 });
    const call = d.inviteMessage.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ eventId: "event_000001", status: "FAILED" });
    expect(call.data).toMatchObject({ status: "QUEUED", error: "" });
  });

  it("cancel queue puts QUEUED back to READY and leaves everything else", async () => {
    const d = withDb(db());
    d.inviteMessage.updateMany.mockResolvedValue({ count: 3 });
    const { POST } = await import("@/app/api/admin/invitations/cancel-queue/route");
    const res = await POST(adminPost({ eventId: "event_000001" }));
    expect(await res.json()).toEqual({ cancelled: 3 });
    expect(d.inviteMessage.updateMany.mock.calls[0][0]).toEqual({ where: { eventId: "event_000001", status: "QUEUED" }, data: { status: "READY", queuedAt: null, leaseUntil: null } });
    expect(JSON.stringify(d.auditLog.create.mock.calls)).toContain("CANCEL_QUEUE");
    expect((await POST(adminPost({ eventId: "!" }))).status).toBe(404);
  });

  it("the test message is refused with a clear text instead of pretending to send", async () => {
    const d = withDb(db());
    d.inviteTemplate.findMany.mockResolvedValue([]);
    const { POST } = await import("@/app/api/admin/invitations/test-send/route");
    const res = await POST(adminPost({ phone: "962791234567", language: "EN" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/PC sender/);
  });
});
