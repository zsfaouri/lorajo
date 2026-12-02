import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { encryptSecret } from "@/lib/invite-crypto";

const db = vi.hoisted(() => ({
  settings: null as Record<string, unknown> | null,
  findMany: vi.fn(),
  update: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  getPrisma: () => ({
    inviteSettings: { findUnique: vi.fn(async () => db.settings) },
    invitee: { findMany: db.findMany, update: db.update },
    auditLog: { create: db.audit },
  }),
}));

import { POST as inbound } from "@/app/api/whatsapp/inbound/route";
import { GET as verify, POST as webhook } from "@/app/api/whatsapp/webhook/route";

process.env.INVITE_ENC_KEY = "route-test-key-0123456789abcdef";
const VERIFY = "verify-token-abcdef123456";
const APP_SECRET = "meta-app-secret-123456";
const INBOUND = "inbound-secret-abcdef123456";
let n = 0;
const ip = () => ({ "x-forwarded-for": `10.9.${Math.floor(++n / 250)}.${n % 250}` });

function setSettings(values: { verifyToken?: string; appSecret?: string; inboundSecret?: string } = {}) {
  db.settings = {
    id: "main",
    provider: "meta",
    ...(values.verifyToken ? { verifyTokenEnc: encryptSecret(values.verifyToken, "verifyTokenEnc") } : {}),
    ...(values.appSecret ? { appSecretEnc: encryptSecret(values.appSecret, "appSecretEnc") } : {}),
    ...(values.inboundSecret ? { inboundSecretEnc: encryptSecret(values.inboundSecret, "inboundSecretEnc") } : {}),
  };
}

beforeEach(() => {
  db.settings = null;
  db.findMany.mockReset().mockResolvedValue([{ id: "inv1", eventId: "ev1" }]);
  db.update.mockReset().mockResolvedValue({});
  db.audit.mockReset().mockResolvedValue({});
  for (const k of ["META_VERIFY_TOKEN", "META_APP_SECRET", "INVITE_INBOUND_SECRET"]) delete process.env[k];
});

const verifyReq = (query: string) => new Request(`http://x/api/whatsapp/webhook?${query}`, { headers: ip() });

describe("GET /api/whatsapp/webhook (Meta verification handshake)", () => {
  it("echoes the challenge only for the right verify token", async () => {
    setSettings({ verifyToken: VERIFY });
    const ok = await verify(verifyReq(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158201444`));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("1158201444");
  });
  it("refuses a wrong token, a wrong mode and a missing token", async () => {
    setSettings({ verifyToken: VERIFY });
    expect((await verify(verifyReq("hub.mode=subscribe&hub.verify_token=wrong-token-xxxxxxxx&hub.challenge=1"))).status).toBe(403);
    expect((await verify(verifyReq(`hub.mode=unsubscribe&hub.verify_token=${VERIFY}&hub.challenge=1`))).status).toBe(403);
    expect((await verify(verifyReq("hub.mode=subscribe&hub.challenge=1"))).status).toBe(403);
  });
  it("fails closed when no verify token is configured (no default token)", async () => {
    setSettings({});
    expect((await verify(verifyReq("hub.mode=subscribe&hub.verify_token=&hub.challenge=1"))).status).toBe(403);
    expect((await verify(verifyReq("hub.mode=subscribe&hub.verify_token=undefined&hub.challenge=1"))).status).toBe(403);
  });
  it("does not echo a non numeric challenge (reflected content)", async () => {
    setSettings({ verifyToken: VERIFY });
    const res = await verify(verifyReq(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=%3Cscript%3E`));
    expect(res.status).toBe(403);
  });
  it("can use the META_VERIFY_TOKEN environment variable", async () => {
    setSettings({});
    process.env.META_VERIFY_TOKEN = "env-verify-token-12345";
    expect((await verify(verifyReq("hub.mode=subscribe&hub.verify_token=env-verify-token-12345&hub.challenge=77"))).status).toBe(200);
  });
});

const payload = (from: string, body: string) => JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from, type: "text", text: { body } }] } }] }] });
const post = (raw: string, headers: Record<string, string> = {}) => webhook(new Request("http://x/api/whatsapp/webhook", { method: "POST", headers: { "content-type": "application/json", ...ip(), ...headers }, body: raw }));
const sign = (raw: string, secret = APP_SECRET) => ({ "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` });

describe("POST /api/whatsapp/webhook", () => {
  it("rejects a missing or wrong signature when an app secret is set, and changes nothing", async () => {
    setSettings({ appSecret: APP_SECRET });
    const raw = payload("962791234567", "yes");
    expect((await post(raw)).status).toBe(401);
    expect((await post(raw, sign(raw, "wrong-secret-0123456789"))).status).toBe(401);
    expect((await post(raw + " ", sign(raw))).status).toBe(401);
    expect(db.update).not.toHaveBeenCalled();
  });
  it("accepts a valid signature and records the answer", async () => {
    setSettings({ appSecret: APP_SECRET });
    const raw = payload("962791234567", "نعم");
    const res = await post(raw, sign(raw));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, updated: 1 });
    expect(db.update).toHaveBeenCalledWith({ where: { id: "inv1" }, data: expect.objectContaining({ rsvp: "YES" }) });
  });
  it("without an app secret it still works but only for exact matches of open events", async () => {
    setSettings({});
    const res = await post(payload("962791234567", "no"));
    expect(res.status).toBe(200);
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { phone: "962791234567", event: { status: "OPEN" } } }));
  });
  it("does nothing when the same number is invited to two open events", async () => {
    setSettings({});
    db.findMany.mockResolvedValue([{ id: "a", eventId: "ev1" }, { id: "b", eventId: "ev2" }]);
    await post(payload("962791234567", "yes"));
    expect(db.update).not.toHaveBeenCalled();
    expect(db.audit).toHaveBeenCalledTimes(1);
  });
  it("answers 200 to delivery receipts and 400 to invalid JSON, and 413 to a huge body", async () => {
    setSettings({});
    expect((await post(JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: "1" }] } }] }] }))).status).toBe(200);
    expect((await post("{not json")).status).toBe(400);
    expect((await post("x".repeat(300 * 1024))).status).toBe(413);
  });
  it("never replies with guest data", async () => {
    setSettings({});
    const body = await (await post(payload("962791234567", "yes"))).text();
    expect(body).toBe(JSON.stringify({ ok: true, updated: 1 }));
  });
});

const inboundReq = (body: unknown, headers: Record<string, string> = {}) =>
  inbound(new Request("http://x/api/whatsapp/inbound", { method: "POST", headers: { "content-type": "application/json", ...ip(), ...headers }, body: JSON.stringify(body) }));

describe("POST /api/whatsapp/inbound (bridge and OpenWA)", () => {
  it("is closed when no secret is configured", async () => {
    setSettings({});
    expect((await inboundReq({ phone: "962791234567", text: "yes" }, { authorization: "Bearer anything-at-all-1234" })).status).toBe(503);
    expect(db.update).not.toHaveBeenCalled();
  });
  it("rejects missing and wrong secrets", async () => {
    setSettings({ inboundSecret: INBOUND });
    expect((await inboundReq({ phone: "962791234567", text: "yes" })).status).toBe(401);
    expect((await inboundReq({ phone: "962791234567", text: "yes" }, { authorization: "Bearer wrong-secret-0123456789" })).status).toBe(401);
    expect(db.update).not.toHaveBeenCalled();
  });
  it("accepts the bridge shape with Bearer and the OpenWA shape with X-Webhook-Secret", async () => {
    setSettings({ inboundSecret: INBOUND });
    const a = await inboundReq({ phone: "962791234567", text: "yes" }, { authorization: `Bearer ${INBOUND}` });
    expect(a.status).toBe(200);
    const b = await inboundReq({ from: "962791234567@c.us", body: "لا", type: "chat" }, { "x-webhook-secret": INBOUND });
    expect(b.status).toBe(200);
    expect(db.update).toHaveBeenCalledTimes(2);
    expect(db.update.mock.calls[1][0].data.rsvp).toBe("NO");
  });
  it("ignores group chats, non-text messages and empty input", async () => {
    setSettings({ inboundSecret: INBOUND });
    const h = { authorization: `Bearer ${INBOUND}` };
    expect(await (await inboundReq({ from: "1203630@g.us", body: "yes" }, h)).json()).toMatchObject({ skipped: "group message" });
    expect(await (await inboundReq({ from: "962791234567@c.us", body: "yes", type: "image" }, h)).json()).toMatchObject({ skipped: "not a text message" });
    expect(await (await inboundReq({}, h)).json()).toMatchObject({ skipped: "no sender or text" });
    expect(db.update).not.toHaveBeenCalled();
  });
});
