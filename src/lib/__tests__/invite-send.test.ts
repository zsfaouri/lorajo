import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-helpers";
import { createSender, THROTTLE_MS, type InviteSender } from "@/lib/invite-sender";
import { chooseTemplate, failedMessageIds, maxBatchFor, prepareMessages, sendBudgetMs, sendMessages, type SendDeps } from "@/lib/invite-send";
import { resolveSettings } from "@/lib/invite-settings";

type Msg = { id: string; status: "READY" | "SENT" | "FAILED"; invitee: { id: string; name: string; phone: string | null; token: string; language: "EN" | "AR" }; template: null | Record<string, unknown> };
const EVENT = { id: "ev1", title: "Spring", titleAr: "", startsAt: null, location: "Hall", locationAr: "", status: "OPEN" };

function msg(i: number, status: Msg["status"] = "READY", phone: string | null = `96279000000${i}`): Msg {
  return { id: `msg_${i}_abcdef`, status, invitee: { id: `inv_${i}_abcdef`, name: `Guest ${i}`, phone, token: `tok${i}`.padEnd(24, "x"), language: "EN" }, template: null };
}

function fakePrisma(messages: Msg[], opts: { locked?: boolean; event?: Record<string, unknown> | null } = {}) {
  const calls: string[] = [];
  const rows = new Map(messages.map((m) => [m.id, { ...m }]));
  return {
    calls,
    rows,
    inviteEvent: {
      findUnique: vi.fn().mockResolvedValue(opts.event === undefined ? EVENT : opts.event),
      updateMany: vi.fn(async (args: { data: { sendLockedUntil: Date | null } }) => {
        calls.push(args.data.sendLockedUntil ? "lock" : "unlock");
        return { count: opts.locked && args.data.sendLockedUntil ? 0 : 1 };
      }),
    },
    inviteMessage: {
      findMany: vi.fn(async (args: { where: { id: { in: string[] }; status: { in: string[] } } }) => messages.filter((m) => args.where.id.in.includes(m.id) && args.where.status.in.includes(rows.get(m.id)!.status))),
      update: vi.fn(async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows.get(args.where.id)! as Record<string, unknown>;
        if (typeof args.data.status === "string") row.status = args.data.status;
        if (typeof args.data.error === "string") row.error = args.data.error;
        if ("providerMessageId" in args.data) row.providerMessageId = args.data.providerMessageId;
        if (args.data.attempts) row.attempts = ((row.attempts as number) ?? 0) + 1;
        if ("recipientName" in args.data) row.snapshot = { name: args.data.recipientName, phone: args.data.recipientPhone, at: args.data.recipientSnapshotAt, body: args.data.body };
        return row;
      }),
    },
    invitee: { update: vi.fn().mockResolvedValue({}) },
  };
}
type P = Parameters<typeof sendMessages>[0];

function fakeSender(impl: (phone: string, message: string) => Promise<string>, throttleMs = 3000, provider: "meta" | "personal" | "openwa" = "personal"): InviteSender {
  return {
    id: provider,
    throttleMs,
    isConfigured: () => true,
    send: vi.fn(async ({ phone, message }) => ({ providerMessageId: await impl(phone, message) })),
    status: vi.fn(),
    start: vi.fn(),
  } as unknown as InviteSender;
}

function deps(sender: InviteSender, over: Partial<SendDeps> = {}): SendDeps {
  return { sender, provider: sender.id, baseUrl: "https://lorajo.org", secrets: ["SECRET-TOKEN-123"], sleep: vi.fn().mockResolvedValue(undefined), ...over };
}

describe("sendMessages", () => {
  it("skips SENT messages, sends READY and FAILED ones, and marks the guest as sent", async () => {
    const messages = [msg(1, "SENT"), msg(2, "READY"), msg(3, "FAILED")];
    const p = fakePrisma(messages);
    const sender = fakeSender(async () => "wamid.X");
    const r = await sendMessages(p as unknown as P, "ev1", messages.map((m) => m.id), deps(sender));
    expect(r).toMatchObject({ sent: 2, failed: 0, skipped: 1, remaining: 0 });
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(p.rows.get(messages[0].id)!.status).toBe("SENT"); // untouched
    expect(p.invitee.update).toHaveBeenCalledTimes(2);
    expect(p.invitee.update.mock.calls[0][0].data).toMatchObject({ sentVia: "WHATSAPP" });
  });

  it("records FAILED with a redacted error and keeps going", async () => {
    const messages = [msg(1), msg(2)];
    const p = fakePrisma(messages);
    let n = 0;
    const sender = fakeSender(async () => {
      if (++n === 1) throw new Error("rejected: Bearer abc123 and SECRET-TOKEN-123");
      return "id2";
    });
    const r = await sendMessages(p as unknown as P, "ev1", messages.map((m) => m.id), deps(sender));
    expect(r).toMatchObject({ sent: 1, failed: 1 });
    const failed = p.rows.get(messages[0].id)! as Record<string, unknown>;
    expect(failed.status).toBe("FAILED");
    expect(String(failed.error)).not.toContain("SECRET-TOKEN-123");
    expect(String(failed.error)).not.toContain("abc123");
    expect(p.rows.get(messages[1].id)!.status).toBe("SENT");
    expect(p.invitee.update).toHaveBeenCalledTimes(1); // only the sent one
  });

  it("throttles between sends but not before the first, using the provider interval", async () => {
    const messages = [msg(1), msg(2), msg(3)];
    const sleep = vi.fn().mockResolvedValue(undefined);
    await sendMessages(fakePrisma(messages) as unknown as P, "ev1", messages.map((m) => m.id), deps(fakeSender(async () => "i", 3000), { sleep }));
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([3000, 3000]);
    const sleep2 = vi.fn().mockResolvedValue(undefined);
    await sendMessages(fakePrisma(messages) as unknown as P, "ev1", messages.map((m) => m.id), deps(fakeSender(async () => "i", 200, "meta"), { sleep: sleep2 }));
    expect(sleep2.mock.calls.map((c) => c[0])).toEqual([200, 200]);
  });

  it("writes the recipient snapshot and attempt count before calling the provider", async () => {
    const messages = [msg(1)];
    const p = fakePrisma(messages);
    const order: string[] = [];
    p.inviteMessage.update.mockImplementationOnce(async () => {
      order.push("snapshot");
      return {};
    });
    const sender = fakeSender(async () => {
      order.push("send");
      return "i";
    });
    await sendMessages(p as unknown as P, "ev1", ["msg_1_abcdef"], deps(sender));
    expect(order).toEqual(["snapshot", "send"]);
    const firstData = p.inviteMessage.update.mock.calls[0][0].data;
    expect(firstData).toMatchObject({ recipientName: "Guest 1", recipientPhone: "962790000001", provider: "personal", attempts: { increment: 1 } });
    expect(firstData.body).toContain("https://lorajo.org/rsvp/");
  });

  it("stops before the time budget runs out and reports what was not attempted", async () => {
    const messages = [msg(1), msg(2), msg(3), msg(4)];
    let t = 0;
    const r = await sendMessages(
      fakePrisma(messages) as unknown as P,
      "ev1",
      messages.map((m) => m.id),
      deps(fakeSender(async () => "i", 3000), { now: () => t, sleep: async (ms) => void (t += ms + 20_000), budgetMs: 60_000 }),
    );
    expect(r.sent + r.remaining).toBe(4);
    expect(r.remaining).toBeGreaterThan(0);
    expect(r.remainingIds).toHaveLength(r.remaining);
    expect(r.remainingIds[0]).toBe(messages[r.sent].id);
  });

  it("refuses a second concurrent send for the same event and always unlocks afterwards", async () => {
    const messages = [msg(1)];
    const locked = fakePrisma(messages, { locked: true });
    await expect(sendMessages(locked as unknown as P, "ev1", [messages[0].id], deps(fakeSender(async () => "i")))).rejects.toMatchObject({ status: 409 });

    const p = fakePrisma(messages);
    const boom = fakeSender(async () => "i");
    p.inviteMessage.findMany.mockRejectedValueOnce(new Error("db down"));
    await expect(sendMessages(p as unknown as P, "ev1", [messages[0].id], deps(boom))).rejects.toThrow();
    expect(p.calls).toEqual(["lock", "unlock"]);
  });

  it("requires an OPEN event, a configured automatic provider and a batch within the limit", async () => {
    const m = [msg(1)];
    await expect(sendMessages(fakePrisma(m, { event: { ...EVENT, status: "DRAFT" } }) as unknown as P, "ev1", ["msg_1_abcdef"], deps(fakeSender(async () => "i")))).rejects.toMatchObject({ status: 409 });
    await expect(sendMessages(fakePrisma(m, { event: null }) as unknown as P, "ev1", ["msg_1_abcdef"], deps(fakeSender(async () => "i")))).rejects.toMatchObject({ status: 404 });
    const manual = createSender(resolveSettings(null));
    await expect(sendMessages(fakePrisma(m) as unknown as P, "ev1", ["msg_1_abcdef"], { ...deps(manual), provider: "manual" })).rejects.toBeInstanceOf(ApiError);
    const unconfigured = { ...fakeSender(async () => "i"), isConfigured: () => false } as InviteSender;
    await expect(sendMessages(fakePrisma(m) as unknown as P, "ev1", ["msg_1_abcdef"], deps(unconfigured))).rejects.toMatchObject({ status: 400 });
    const tooMany = Array.from({ length: 300 }, (_, i) => `msg_${i}_abcdef`);
    await expect(sendMessages(fakePrisma(m) as unknown as P, "ev1", tooMany, deps(fakeSender(async () => "i", 200, "meta")))).rejects.toMatchObject({ status: 400 });
  });

  it("fails a guest without a phone instead of calling the provider", async () => {
    const messages = [msg(1, "READY", null)];
    const sender = fakeSender(async () => "i");
    const r = await sendMessages(fakePrisma(messages) as unknown as P, "ev1", [messages[0].id], deps(sender));
    expect(r.failed).toBe(1);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("stops the whole batch with a clear error when the template image cannot be loaded (non-meta)", async () => {
    const m = msg(1);
    m.template = { id: "tpl_1_abcdef", body: "Hi {{name}} {{rsvp_link}}", mediaUrl: "https://img.example.org/a.png", mediaDriveId: "", mediaName: "", mediaMimeType: "" };
    const sender = fakeSender(async () => "i");
    await expect(
      sendMessages(fakePrisma([m]) as unknown as P, "ev1", [m.id], deps(sender, { loadMedia: async () => { throw new Error("download failed"); } })),
    ).rejects.toMatchObject({ status: 400 });
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("loads each template image once and attaches it", async () => {
    const t = { id: "tpl_1_abcdef", body: "Hi {{name}}", mediaUrl: "https://img.example.org/a.png", mediaDriveId: "", mediaName: "a.png", mediaMimeType: "image/png" };
    const a = msg(1);
    const b = msg(2);
    a.template = t;
    b.template = t;
    const loadMedia = vi.fn().mockResolvedValue({ bytes: Buffer.from("x"), mimeType: "image/png", name: "a.png", url: t.mediaUrl });
    const sender = fakeSender(async () => "i");
    await sendMessages(fakePrisma([a, b]) as unknown as P, "ev1", [a.id, b.id], deps(sender, { loadMedia }));
    expect(loadMedia).toHaveBeenCalledTimes(1);
    expect((sender.send as ReturnType<typeof vi.fn>).mock.calls.every((c) => Boolean(c[0].media?.bytes))).toBe(true);
  });
});

describe("batch sizing", () => {
  it("meta allows large batches, slow providers get small ones, manual none", () => {
    expect(maxBatchFor("meta", 270_000)).toBe(158);
    expect(maxBatchFor("personal", 270_000)).toBe(60);
    expect(maxBatchFor("openwa", 270_000)).toBe(60);
    expect(maxBatchFor("manual")).toBe(0);
    expect(maxBatchFor("meta", 1_000_000)).toBe(200);
    expect(maxBatchFor("personal", 20_000)).toBeGreaterThanOrEqual(1);
  });
  it("the time budget is configurable and clamped", () => {
    const keep = process.env.INVITE_SEND_BUDGET_SECONDS;
    process.env.INVITE_SEND_BUDGET_SECONDS = "50";
    expect(sendBudgetMs()).toBe(50_000);
    process.env.INVITE_SEND_BUDGET_SECONDS = "99999";
    expect(sendBudgetMs()).toBe(290_000);
    process.env.INVITE_SEND_BUDGET_SECONDS = "abc";
    expect(sendBudgetMs()).toBe(270_000);
    if (keep === undefined) delete process.env.INVITE_SEND_BUDGET_SECONDS;
    else process.env.INVITE_SEND_BUDGET_SECONDS = keep;
    expect(THROTTLE_MS.personal).toBe(3000);
  });
});

describe("chooseTemplate", () => {
  const d = (n: number) => new Date(2025, 0, n);
  const t = [
    { id: "a", language: "EN" as const, body: "", isActive: false, createdAt: d(1) },
    { id: "b", language: "EN" as const, body: "", isActive: true, createdAt: d(2) },
    { id: "c", language: "AR" as const, body: "", isActive: false, createdAt: d(3) },
    { id: "d", language: "AR" as const, body: "", isActive: false, createdAt: d(2) },
  ];
  it("uses the explicit template, else the active one, else the oldest of the language", () => {
    expect(chooseTemplate(t, "EN", "a")?.id).toBe("a");
    expect(chooseTemplate(t, "EN")?.id).toBe("b");
    expect(chooseTemplate(t, "AR")?.id).toBe("d");
    expect(chooseTemplate([], "EN")).toBeNull();
    expect(chooseTemplate(t, "EN", "missing")).toBeNull();
  });
});

describe("prepareMessages", () => {
  function prepPrisma(invitees: unknown[]) {
    return {
      inviteEvent: { findUnique: vi.fn().mockResolvedValue({ ...EVENT, startsAt: null }) },
      inviteTemplate: {
        findMany: vi.fn().mockResolvedValue([
          { id: "tpl_en_active", language: "EN", body: "Hi {{name}} yes {{attending_link}} no {{not_attending_link}}", isActive: true, createdAt: new Date(1) },
        ]),
      },
      invitee: { findMany: vi.fn().mockResolvedValue(invitees) },
      inviteMessage: { createMany: vi.fn().mockResolvedValue({ count: 1 }), update: vi.fn().mockResolvedValue({}) },
    };
  }
  const inv = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `G ${id}`, phone: "962791234567", token: "T".repeat(24), language: "EN", message: null, ...over });
  type PP = Parameters<typeof prepareMessages>[0];

  it("creates new, refreshes READY/FAILED, never touches SENT, skips guests without a phone", async () => {
    const p = prepPrisma([inv("a"), inv("b", { message: { id: "m_b", status: "READY" } }), inv("c", { message: { id: "m_c", status: "SENT" } }), inv("d", { phone: null })]);
    const r = await prepareMessages(p as unknown as PP, { eventId: "ev1", baseUrl: "https://lorajo.org/" });
    expect(r).toEqual({ total: 4, created: 1, refreshed: 1, skippedSent: 1, noPhone: 1 });
    const created = p.inviteMessage.createMany.mock.calls[0][0].data[0];
    expect(created.body).toBe(`Hi G a yes https://lorajo.org/rsvp/${"T".repeat(24)}?response=YES no https://lorajo.org/rsvp/${"T".repeat(24)}?response=NO`);
    expect(created.templateId).toBe("tpl_en_active");
    expect(p.inviteMessage.update).toHaveBeenCalledTimes(1);
    expect(p.inviteMessage.update.mock.calls[0][0].where).toEqual({ id: "m_b" });
  });

  it("never exposes a token in a message body unless it is the guest's own link", async () => {
    const p = prepPrisma([inv("a")]);
    await prepareMessages(p as unknown as PP, { eventId: "ev1", baseUrl: "https://lorajo.org" });
    const body: string = p.inviteMessage.createMany.mock.calls[0][0].data[0].body;
    expect(body.match(/rsvp\/([A-Za-z0-9_-]+)/g)?.every((x) => x.includes("T".repeat(24)))).toBe(true);
  });
});

describe("failedMessageIds", () => {
  it("returns a capped list and the total", async () => {
    const p = { inviteMessage: { findMany: vi.fn().mockResolvedValue([{ id: "a" }, { id: "b" }]), count: vi.fn().mockResolvedValue(7) } };
    expect(await failedMessageIds(p as unknown as Parameters<typeof failedMessageIds>[0], "ev1", 2)).toEqual({ ids: ["a", "b"], total: 7 });
  });
});
