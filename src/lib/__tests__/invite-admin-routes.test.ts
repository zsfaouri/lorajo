import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { encryptSecret } from "@/lib/invite-crypto";

const h = vi.hoisted(() => ({
  session: null as { email: string; version: string } | null,
  prisma: {} as Record<string, unknown>,
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => h.session }));
vi.mock("@/lib/session", () => ({ tokenVersionFor: async () => "v1" }));
vi.mock("@/lib/prisma", () => ({ requirePrisma: () => h.prisma, getPrisma: () => h.prisma }));

process.env.INVITE_ENC_KEY = "admin-route-key-0123456789abcdef";
const ACCESS_TOKEN = "EAAGplaintextAccessToken0123456789abcdefghijklmnop";
const SESSION = { email: "admin@example.org", version: "v1" };
let n = 0;
const ip = () => ({ "x-forwarded-for": `10.7.${Math.floor(++n / 250)}.${n % 250}` });
const post = (body: unknown, method = "POST") =>
  new NextRequest("http://x/api/admin/x", { method, headers: { "content-type": "application/json", ...ip() }, ...(method === "GET" || method === "HEAD" ? {} : { body: JSON.stringify(body) }) });

function basePrisma(extra: Record<string, unknown> = {}) {
  return {
    adminUser: { findUnique: vi.fn().mockResolvedValue({ passwordHash: "x" }) },
    auditLog: { create: vi.fn().mockResolvedValue({}), findFirst: vi.fn().mockResolvedValue(null) },
    inviteSettings: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({}), count: vi.fn().mockResolvedValue(1) },
    ...extra,
  };
}

beforeEach(() => {
  h.session = SESSION;
  h.prisma = basePrisma();
  vi.unstubAllGlobals();
});

describe("every admin invitations route requires a session", () => {
  const routes: [string, string[]][] = [
    ["@/app/api/admin/invitations/events/route", ["GET", "POST"]],
    ["@/app/api/admin/invitations/events/[id]/route", ["GET", "PUT", "DELETE"]],
    ["@/app/api/admin/invitations/events/[id]/invitees/route", ["GET", "POST"]],
    ["@/app/api/admin/invitations/events/[id]/invitees/[inviteeId]/route", ["PUT", "DELETE"]],
    ["@/app/api/admin/invitations/events/[id]/import/route", ["POST"]],
    ["@/app/api/admin/invitations/events/[id]/export/route", ["GET"]],
    ["@/app/api/admin/invitations/events/[id]/backup/route", ["GET"]],
    ["@/app/api/admin/invitations/templates/route", ["GET", "POST"]],
    ["@/app/api/admin/invitations/templates/[id]/route", ["PUT", "DELETE"]],
    ["@/app/api/admin/invitations/templates/[id]/media/route", ["GET", "POST", "DELETE"]],
    ["@/app/api/admin/invitations/render-message/route", ["GET"]],
    ["@/app/api/admin/invitations/card-preview/route", ["GET"]],
    ["@/app/api/admin/invitations/events/[id]/invitees/[inviteeId]/card/route", ["GET"]],
    ["@/app/api/admin/invitations/mark-sent/route", ["POST"]],
    ["@/app/api/admin/invitations/settings/route", ["GET", "PUT"]],
    ["@/app/api/admin/invitations/status/route", ["GET", "POST"]],
    ["@/app/api/admin/invitations/send/route", ["POST"]],
    ["@/app/api/admin/invitations/retry-failed/route", ["POST"]],
    ["@/app/api/admin/invitations/prepare/route", ["POST"]],
    ["@/app/api/admin/invitations/health/route", ["GET"]],
    ["@/app/api/admin/invitations/sheets/detect/route", ["POST"]],
    ["@/app/api/admin/invitations/test-send/route", ["POST"]],
    ["@/app/api/admin/invitations/pc-key/route", ["POST"]],
    ["@/app/api/admin/invitations/cancel-queue/route", ["POST"]],
  ];
  for (const [path, methods] of routes) {
    it(`${path.replace("@/app/api/admin/invitations/", "")}: ${methods.join(", ")} give 401 without a session and touch nothing`, async () => {
      h.session = null;
      const mod = (await import(/* @vite-ignore */ path)) as Record<string, (req: Request, c: unknown) => Promise<Response>>;
      for (const m of methods) {
        const res = await mod[m](post({ eventId: "abcdef123456", confirm: "SEND SELECTED" }, m), { params: Promise.resolve({ id: "abcdef123456", inviteeId: "abcdef123456" }) });
        expect(res.status, `${m} ${path}`).toBe(401);
      }
    });
  }
});

describe("settings API never returns secrets", () => {
  async function importSettings() {
    return await import("@/app/api/admin/invitations/settings/route");
  }
  const storedRow = () => ({
    id: "main",
    provider: "meta",
    graphVersion: "v23.0",
    phoneNumberId: "123456789012",
    senderPhone: "962791234567",
    bridgeUrl: "",
    openwaApiUrl: "",
    accessTokenEnc: encryptSecret(ACCESS_TOKEN, "accessTokenEnc"),
    verifyTokenEnc: encryptSecret("verify-token-abcdefgh", "verifyTokenEnc"),
    appSecretEnc: encryptSecret("app-secret-0123456789ab", "appSecretEnc"),
  });

  it("GET returns booleans and a masked hint only", async () => {
    h.prisma = basePrisma({ inviteSettings: { findUnique: vi.fn().mockResolvedValue(storedRow()) } });
    const { GET } = await importSettings();
    const res = await GET();
    const text = await res.text();
    expect(res.status).toBe(200);
    for (const secret of [ACCESS_TOKEN, "verify-token-abcdefgh", "app-secret-0123456789ab"]) expect(text).not.toContain(secret);
    expect(text).not.toContain("v1:"); // not even the ciphertext
    const json = JSON.parse(text);
    expect(json.secrets.accessToken).toMatchObject({ set: true, hint: "••••mnop", fromEnv: false });
    expect(json.secrets.bridgeToken).toMatchObject({ set: false, hint: null });
    expect(json.provider).toBe("meta");
    expect(json.encryptionReady).toBe(true);
  });

  it("PUT stores only ciphertext, answers without the secret, and audits field names only", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const findUnique = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(null);
    h.prisma = basePrisma({ inviteSettings: { findUnique, upsert } });
    const { PUT } = await importSettings();
    const res = await PUT(post({ provider: "meta", phoneNumberId: "123456789012", accessToken: ACCESS_TOKEN, senderPhone: "0791234567" }, "PUT"));
    expect(res.status).toBe(200);
    const stored = JSON.stringify(upsert.mock.calls[0][0]);
    expect(stored).not.toContain(ACCESS_TOKEN);
    expect(upsert.mock.calls[0][0].update.accessTokenEnc).toMatch(/^v1:/);
    expect(upsert.mock.calls[0][0].update.senderPhone).toBe("962791234567");
    expect(await res.text()).not.toContain(ACCESS_TOKEN);
    const audit = JSON.stringify((h.prisma.auditLog as { create: ReturnType<typeof vi.fn> }).create.mock.calls);
    expect(audit).not.toContain(ACCESS_TOKEN);
    expect(audit).toContain("accessToken");
  });

  it("PUT validates input and refuses to store secrets without an encryption key", async () => {
    const { PUT } = await importSettings();
    expect((await PUT(post({ provider: "telegram" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({ graphVersion: "23" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({ phoneNumberId: "abc" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({ bridgeUrl: "http://evil.example.org" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({ bridgeUrl: "https://user:pw@bridge.example.org" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({ openwaApiUrl: "https://169.254.169.254/latest" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({ accessToken: "short" }, "PUT"))).status).toBe(400);
    expect((await PUT(post({}, "PUT"))).status).toBe(400);
    expect((await PUT(post({ clearSecrets: ["nope"] }, "PUT"))).status).toBe(400);
    const keep = process.env.INVITE_ENC_KEY;
    delete process.env.INVITE_ENC_KEY;
    delete process.env.ADMIN_SECRET;
    expect((await PUT(post({ accessToken: ACCESS_TOKEN }, "PUT"))).status).toBe(503);
    process.env.INVITE_ENC_KEY = keep;
  });

  it("an empty secret field keeps the stored value and clearSecrets removes it", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    h.prisma = basePrisma({ inviteSettings: { findUnique: vi.fn().mockResolvedValue(storedRow()), upsert } });
    const { PUT } = await importSettings();
    await PUT(post({ provider: "meta", accessToken: "", clearSecrets: ["verifyToken"] }, "PUT"));
    const update = upsert.mock.calls[0][0].update;
    expect("accessTokenEnc" in update).toBe(false);
    expect(update.verifyTokenEnc).toBe("");
  });

  it("a secret that cannot be decrypted is flagged, never leaked", async () => {
    h.prisma = basePrisma({ inviteSettings: { findUnique: vi.fn().mockResolvedValue({ ...storedRow(), accessTokenEnc: "v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }) } });
    const { GET } = await importSettings();
    const json = await (await GET()).json();
    expect(json.secrets.accessToken).toMatchObject({ set: false, unreadable: true });
  });
});

describe("send, retry and prepare", () => {
  it("send requires the exact confirmation text before touching anything", async () => {
    const { POST } = await import("@/app/api/admin/invitations/send/route");
    for (const confirm of [undefined, "", "send selected", "SEND SELECTED ", "yes"]) {
      const res = await POST(post({ eventId: "abcdef123456", messageIds: ["abcdef123456"], ...(confirm === undefined ? {} : { confirm }) }) as never);
      expect(res.status).toBe(400);
    }
    expect((h.prisma as { inviteSettings: { findUnique: ReturnType<typeof vi.fn> } }).inviteSettings.findUnique).not.toHaveBeenCalled();
  });

  it("send refuses the manual provider and validates ids", async () => {
    const { POST } = await import("@/app/api/admin/invitations/send/route");
    const noIds = await POST(post({ eventId: "abcdef123456", confirm: "SEND SELECTED" }) as never);
    expect(noIds.status).toBe(400);
    const manual = await POST(post({ eventId: "abcdef123456", messageIds: ["abcdef123456"], confirm: "SEND SELECTED" }) as never);
    expect(manual.status).toBe(400);
    expect((await manual.json()).error).toMatch(/manual/i);
    expect((await POST(post({ eventId: "../x", messageIds: ["abcdef123456"], confirm: "SEND SELECTED" }) as never)).status).toBe(404);
    expect((await POST(post({ eventId: "abcdef123456", messageIds: ["bad id"], confirm: "SEND SELECTED" }) as never)).status).toBe(400);
  });

  it("send end to end with Meta: skips SENT, sends the rest with each guest's card, never returns the token", async () => {
    // Without a template the built-in wording and the default card are used: Meta gets one media upload per guest, then the message.
    const fetchMock = vi.fn().mockImplementation(async (url: string) =>
      new Response(JSON.stringify(String(url).endsWith("/media") ? { id: "media.OK" } : { messages: [{ id: "wamid.OK" }] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const mk = (id: string, status: string, phone: string) => ({ id, status, invitee: { id: `inv_${id}`, name: id, phone, token: "T".repeat(24), language: "EN" }, template: null });
    const messages = [mk("msg_sent_aaaa", "SENT", "962791111111"), mk("msg_ready_bbb", "READY", "962792222222"), mk("msg_fail_cccc", "FAILED", "962793333333")];
    const updates: string[] = [];
    h.prisma = basePrisma({
      inviteSettings: {
        findUnique: vi.fn().mockResolvedValue({ id: "main", provider: "meta", phoneNumberId: "123456789012", accessTokenEnc: encryptSecret(ACCESS_TOKEN, "accessTokenEnc") }),
      },
      inviteEvent: {
        findUnique: vi.fn().mockResolvedValue({ id: "abcdef123456", title: "T", titleAr: "", startsAt: null, location: "", locationAr: "", details: "", detailsAr: "", cardImage: "", status: "OPEN" }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      inviteMessage: {
        findMany: vi.fn().mockImplementation(async (a: { where: { status: { in: string[] } } }) => messages.filter((m) => a.where.status.in.includes(m.status))),
        update: vi.fn().mockImplementation(async (a: { where: { id: string }; data: { status?: string } }) => void (a.data.status && updates.push(`${a.where.id}:${a.data.status}`))),
      },
      invitee: { update: vi.fn().mockResolvedValue({}) },
    });
    const { POST } = await import("@/app/api/admin/invitations/send/route");
    const res = await POST(post({ eventId: "abcdef123456", messageIds: messages.map((m) => m.id), confirm: "SEND SELECTED" }) as never);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain(ACCESS_TOKEN);
    expect(JSON.parse(text)).toMatchObject({ sent: 2, failed: 0, skipped: 1, remaining: 0 });
    const { loadCanvas } = await import("@/lib/invite-card");
    const withCards = Boolean(await loadCanvas());
    expect(fetchMock).toHaveBeenCalledTimes(withCards ? 4 : 2);
    if (withCards) {
      const sends = fetchMock.mock.calls.filter((c) => !String(c[0]).endsWith("/media")).map((c) => JSON.parse(String(c[1].body)));
      for (const body of sends) expect(body).toMatchObject({ type: "image", image: { id: "media.OK" } });
    }
    expect(updates).toEqual(["msg_ready_bbb:SENT", "msg_fail_cccc:SENT"]);
    for (const call of fetchMock.mock.calls) expect(String(call[1].body)).not.toContain(ACCESS_TOKEN);
  }, 30_000);

  it("retry-failed requires the confirmation too", async () => {
    const { POST } = await import("@/app/api/admin/invitations/retry-failed/route");
    expect((await POST(post({ eventId: "abcdef123456" }) as never)).status).toBe(400);
    expect((await POST(post({ eventId: "abcdef123456", confirm: "nope" }) as never)).status).toBe(400);
  });

  it("rate limits the send endpoint per admin", async () => {
    const { POST } = await import("@/app/api/admin/invitations/send/route");
    h.session = { email: "ratelimited@example.org", version: "v1" };
    let last = 0;
    for (let i = 0; i < 70; i++) last = (await POST(post({ eventId: "abcdef123456" }) as never)).status;
    expect(last).toBe(429);
  });
});

describe("status route", () => {
  it("returns provider state without secrets", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ display_phone_number: "+962 7 9123 4567", verified_name: "LORA" }), { status: 200 })));
    h.prisma = basePrisma({ inviteSettings: { findUnique: vi.fn().mockResolvedValue({ id: "main", provider: "meta", phoneNumberId: "123456789012", accessTokenEnc: encryptSecret(ACCESS_TOKEN, "accessTokenEnc") }) } });
    const { GET } = await import("@/app/api/admin/invitations/status/route");
    const res = await GET();
    const text = await res.text();
    expect(text).not.toContain(ACCESS_TOKEN);
    expect(JSON.parse(text)).toMatchObject({ provider: "meta", state: "ready", throttleMs: 200, maxBatch: expect.any(Number) });
  });
});
