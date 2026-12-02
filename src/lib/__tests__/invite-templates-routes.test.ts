import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ prisma: {} as Record<string, unknown> }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ email: "admin@example.org", version: "v1" }) }));
vi.mock("@/lib/session", () => ({ tokenVersionFor: async () => "v1" }));
vi.mock("@/lib/prisma", () => ({ requirePrisma: () => h.prisma, getPrisma: () => h.prisma }));

import { pickTemplateData } from "@/lib/invite-templates";

let n = 0;
const req = (body: unknown, method = "POST", url = "http://x/api/admin/invitations/t") =>
  new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.3.${Math.floor(++n / 250)}.${n % 250}` }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
const ctx = { params: Promise.resolve({ id: "abcdef123456" }) };

beforeEach(() => {
  h.prisma = {
    adminUser: { findUnique: vi.fn().mockResolvedValue({ passwordHash: "x" }) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
});

describe("pickTemplateData", () => {
  it("only picks known fields and validates them", () => {
    const { data, isActive } = pickTemplateData({ name: " A ", language: "AR", body: "x", isActive: true, mediaDriveId: "hack", id: "x", createdAt: "x" }, "create");
    expect(data).toEqual({ name: "A", language: "AR", body: "x" });
    expect(isActive).toBe(true);
  });
  it("a pasted image URL must be https and sets the Drive id when it is a Drive link", () => {
    const ok = pickTemplateData({ mediaUrl: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view" }, "update");
    expect(ok.data).toMatchObject({ mediaUrl: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view", mediaDriveId: "1AbCdEfGhIjKlMnOp", mediaName: "" });
    expect(() => pickTemplateData({ mediaUrl: "http://x.example.org/a.png" }, "update")).toThrow();
    expect(() => pickTemplateData({ mediaUrl: 5 }, "update")).toThrow();
    expect(pickTemplateData({ mediaUrl: "" }, "update").data.mediaUrl).toBe("");
  });
  it("rejects bad language, empty updates and non boolean isActive", () => {
    expect(() => pickTemplateData({ name: "x", body: "y", language: "FR" }, "create")).toThrow();
    expect(() => pickTemplateData({ name: "x", body: "y" }, "create")).toThrow();
    expect(() => pickTemplateData({}, "update")).toThrow();
    expect(() => pickTemplateData({ isActive: "yes" }, "update")).toThrow();
  });
});

describe("template routes", () => {
  it("activating a template switches the others of that language off in one transaction", async () => {
    const calls: string[] = [];
    h.prisma = {
      ...h.prisma,
      inviteTemplate: {
        findUnique: vi.fn().mockResolvedValue({ language: "EN", isActive: false }),
        updateMany: vi.fn((a) => (calls.push(`off:${JSON.stringify(a.where)}`), "off")),
        update: vi.fn((a) => (calls.push(`on:${a.data.isActive}`), "on")),
      },
      $transaction: vi.fn(async (ops: unknown[]) => [ops[0], { id: "abcdef123456" }]),
    };
    const { PUT } = await import("@/app/api/admin/invitations/templates/[id]/route");
    const res = await PUT(req({ isActive: true }, "PUT"), ctx);
    expect(res.status).toBe(200);
    expect(calls[0]).toContain('"language":"EN"');
    expect(calls[0]).toContain("NOT");
    expect(calls[1]).toBe("on:true");
    expect((h.prisma.$transaction as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it("the media route accepts only a real JPEG or PNG and never stores bytes in the database", async () => {
    vi.doMock("@/lib/google-drive", () => ({ uploadToGoogleDrive: vi.fn().mockResolvedValue({ id: "DRIVEID1234567", url: "https://drive.google.com/thumbnail?id=DRIVEID1234567" }), downloadGoogleDriveFile: vi.fn() }));
    vi.resetModules();
    const update = vi.fn().mockResolvedValue({ id: "abcdef123456" });
    h.prisma = { ...h.prisma, inviteTemplate: { findUnique: vi.fn().mockResolvedValue({ id: "abcdef123456" }), update } };
    const { POST } = await import("@/app/api/admin/invitations/templates/[id]/media/route");
    const form = (bytes: Uint8Array, type: string) => {
      const f = new FormData();
      f.append("file", new File([new Uint8Array(bytes)], "a.png", { type }));
      return new NextRequest("http://x/api/admin/invitations/templates/abcdef123456/media", { method: "POST", headers: { "x-forwarded-for": `10.4.0.${++n % 250}` }, body: f });
    };
    const bad = await POST(form(new TextEncoder().encode("<svg onload=alert(1)>"), "image/png"), ctx);
    expect(bad.status).toBe(400);
    expect(update).not.toHaveBeenCalled();
    const good = await POST(form(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]), "image/png"), ctx);
    expect(good.status).toBe(200);
    const data = update.mock.calls[0][0].data;
    expect(Object.keys(data).sort()).toEqual(["mediaDriveId", "mediaMimeType", "mediaName", "mediaUrl"]);
    vi.doUnmock("@/lib/google-drive");
  });
});

describe("import, export and backup routes", () => {
  it("importing a sheet with an empty tab list is rejected (no tab is ever imported by default)", async () => {
    const { POST } = await import("@/app/api/admin/invitations/events/[id]/import/route");
    for (const tabs of [[], undefined as unknown, "Shouq", [""]]) {
      const body: Record<string, unknown> = { sheetUrl: "https://docs.google.com/spreadsheets/d/1021Z6KyT-dF97FVJAG3c4Nr6thASDpuhPu-hFC_fTA0/edit", commit: true };
      if (tabs !== undefined) body.tabs = tabs;
      else continue;
      const res = await POST(req(body), ctx);
      expect(res.status, JSON.stringify(tabs)).toBe(400);
    }
    const noSheet = await POST(req({ csv: "Name,Phone\nA,0791111111", tabs: ["x"] }), ctx);
    expect(noSheet.status).toBe(400);
  });

  it("export rejects unknown filters and filters by response", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    h.prisma = { ...h.prisma, inviteEvent: { findUniqueOrThrow: vi.fn().mockResolvedValue({ title: "Spring" }) }, invitee: { findMany } };
    const { GET } = await import("@/app/api/admin/invitations/events/[id]/export/route");
    expect((await GET(req(null, "GET", "http://x/e?rsvp=BOGUS"), ctx)).status).toBe(400);
    const res = await GET(req(null, "GET", "http://x/e?rsvp=YES"), ctx);
    expect(res.status).toBe(200);
    expect(findMany.mock.calls[0][0].where).toEqual({ eventId: "abcdef123456", rsvp: "YES" });
    expect(res.headers.get("content-disposition")).toContain("-yes.csv");
    expect(await res.text()).toContain("Message status");
    // The per-list Export CSV buttons on the Responses panel.
    for (const [filter, suffix] of [["NO", "-no.csv"], ["PENDING", "-pending.csv"]] as const) {
      findMany.mockClear();
      const r = await GET(req(null, "GET", `http://x/e?rsvp=${filter}`), ctx);
      expect(r.status).toBe(200);
      expect(findMany.mock.calls[0][0].where).toEqual({ eventId: "abcdef123456", rsvp: filter });
      expect(r.headers.get("content-disposition")).toContain(suffix);
    }
    findMany.mockClear();
    const all = await GET(req(null, "GET", "http://x/e?rsvp=ALL"), ctx);
    expect(all.status).toBe(200);
    expect(findMany.mock.calls[0][0].where).toEqual({ eventId: "abcdef123456" });
    expect(all.headers.get("content-disposition")).toMatch(/rsvp-Spring\.csv/);
  });

  it("backup is a complete JSON download without lock fields or provider secrets", async () => {
    h.prisma = {
      ...h.prisma,
      inviteEvent: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "abcdef123456", title: "Spring", sendLockedUntil: new Date() }) },
      invitee: { findMany: vi.fn().mockResolvedValue([{ id: "i1", name: "A", token: "T".repeat(24) }]) },
      inviteMessage: { findMany: vi.fn().mockResolvedValue([{ id: "m1", templateId: "t1", body: "hello" }]) },
      inviteTemplate: { findMany: vi.fn().mockResolvedValue([{ id: "t1", name: "T", body: "hi" }]) },
    };
    const { GET } = await import("@/app/api/admin/invitations/events/[id]/backup/route");
    const res = await GET(req(null, "GET"), ctx);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="backup-Spring-\d{4}-\d{2}-\d{2}\.json"/);
    const json = JSON.parse(await res.text());
    expect(json).toMatchObject({ format: "lora-invitations-backup", version: 1, invitees: [{ id: "i1" }], messages: [{ id: "m1" }], templates: [{ id: "t1" }] });
    expect(json.event.sendLockedUntil).toBeUndefined();
    expect(JSON.stringify(json)).not.toMatch(/accessToken|Enc"/);
  });
});
