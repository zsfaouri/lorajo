import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CARD_LIMITS, DEFAULT_CARD_CONFIG, fitFontSize, layoutName, normalizeCardConfig, parseCardConfig, serializeCardConfig } from "@/lib/invite-card-config";
import { cardLinkLine, cardUrlFor, chooseCardTemplate } from "@/lib/invite-card-data";
import { sendMessages, type SendDeps } from "@/lib/invite-send";
import type { InviteSender } from "@/lib/invite-sender";
import { pickTemplateData } from "@/lib/invite-templates";

const h = vi.hoisted(() => ({ prisma: null as Record<string, unknown> | null, session: null as { email: string; version: string } | null }));
vi.mock("@/lib/prisma", () => ({ getPrisma: () => h.prisma, requirePrisma: () => h.prisma }));
vi.mock("@/lib/auth", () => ({ getSession: async () => h.session }));
vi.mock("@/lib/session", () => ({ tokenVersionFor: async () => "v1" }));

/* ------------------------------ config ------------------------------ */

describe("card config validation and clamping", () => {
  it("returns the defaults for empty, invalid and non-object input", () => {
    expect(parseCardConfig("")).toEqual(DEFAULT_CARD_CONFIG);
    expect(parseCardConfig(null)).toEqual(DEFAULT_CARD_CONFIG);
    expect(parseCardConfig("{not json")).toEqual(DEFAULT_CARD_CONFIG);
    expect(normalizeCardConfig([1, 2])).toEqual(DEFAULT_CARD_CONFIG);
    expect(normalizeCardConfig("x")).toEqual(DEFAULT_CARD_CONFIG);
  });

  it("clamps numbers to their limits and rounds to one decimal", () => {
    const c = normalizeCardConfig({ x: 250, y: -4, nameSize: 99, prefixSize: 0.01 });
    expect(c.x).toBe(CARD_LIMITS.x.max);
    expect(c.y).toBe(CARD_LIMITS.y.min);
    expect(c.nameSize).toBe(CARD_LIMITS.nameSize.max);
    expect(c.prefixSize).toBe(CARD_LIMITS.prefixSize.min);
    expect(normalizeCardConfig({ x: "42.26" }).x).toBe(42.3);
    expect(normalizeCardConfig({ x: "abc", y: NaN, nameSize: Infinity }).x).toBe(DEFAULT_CARD_CONFIG.x);
  });

  it("accepts only known enums and #rrggbb colours", () => {
    expect(normalizeCardConfig({ align: "middle", font: "comic", color: "red", shadow: "yes" })).toMatchObject({ align: "right", font: "kufi", color: "#ffffff", shadow: true });
    expect(normalizeCardConfig({ align: "center", font: "naskh", color: "#ABCDEF", shadow: false })).toMatchObject({ align: "center", font: "naskh", color: "#abcdef", shadow: false });
  });

  it("cleans prefix text: control characters removed, length capped, empty allowed", () => {
    const c = normalizeCardConfig({ prefixAr: "", prefixEn: "A\u0000B\n C".padEnd(200, "x") });
    expect(c.prefixAr).toBe("");
    expect(c.prefixEn.startsWith("A B C")).toBe(true);
    expect(c.prefixEn.length).toBe(CARD_LIMITS.prefixMax);
    expect(normalizeCardConfig({}).prefixAr).toBe(DEFAULT_CARD_CONFIG.prefixAr);
  });

  it("drops unknown keys when serializing", () => {
    const json = serializeCardConfig({ ...DEFAULT_CARD_CONFIG, evil: "<script>" } as never);
    expect(JSON.parse(json)).toEqual(DEFAULT_CARD_CONFIG);
    expect(json).not.toContain("script");
  });

  it("template picker stores a clamped JSON and validates the card fields", () => {
    const { data } = pickTemplateData({ cardEnabled: true, cardImageUrl: "", cardConfig: { x: 500, color: "#00ff00", junk: 1 } }, "update");
    expect(data.cardEnabled).toBe(true);
    expect(data.cardImageUrl).toBe("");
    expect(JSON.parse(data.cardConfig!)).toMatchObject({ x: 100, color: "#00ff00" });
    expect(data.cardConfig).not.toContain("junk");
    expect(() => pickTemplateData({ cardEnabled: "yes" }, "update")).toThrow(/true or false/);
    expect(() => pickTemplateData({ cardConfig: "x" }, "update")).toThrow(/object/);
    expect(() => pickTemplateData({ cardImageUrl: "http://insecure.example.org/a.jpg" }, "update")).toThrow(/https/);
    expect(() => pickTemplateData({ cardImageUrl: "https://127.0.0.1/a.jpg" }, "update")).toThrow(/not allowed/);
    expect(pickTemplateData({ cardImageUrl: "1AbCdEfGhIjKlMnOpQrStUvWxYz" }, "update").data.cardImageUrl).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz");
    expect(pickTemplateData({ cardImageUrl: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view" }, "update").data.cardImageUrl).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz");
    expect(pickTemplateData({ cardConfig: null }, "update").data.cardConfig).toBe("");
  });
});

/* ----------------------------- long names ----------------------------- */

describe("long names shrink to fit", () => {
  // A fake measurer: each character is 0.55 em wide.
  const measure = (text: string, size: number) => text.length * size * 0.55;

  it("keeps the requested size when the name fits", () => {
    expect(fitFontSize((s) => measure("Sara", s), 60, 700, 20)).toBe(60);
  });

  it("shrinks until the name is within the maximum width, never below the minimum", () => {
    const size = fitFontSize((s) => measure("x".repeat(40), s), 60, 700, 20);
    expect(measure("x".repeat(40), size)).toBeLessThanOrEqual(700);
    expect(size).toBeLessThan(60);
    expect(size).toBeGreaterThanOrEqual(20);
    expect(fitFontSize((s) => measure("x".repeat(400), s), 60, 700, 20)).toBe(20);
  });

  it("wraps a very long multi-word name onto two lines instead of shrinking it to a sliver", () => {
    const name = "الدكتور عبد الرحمن محمد عبد الكريم القاضي الحسيني";
    const layout = layoutName(name, measure, 60, 700, 20);
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines.join(" ")).toBe(name);
    for (const line of layout.lines) expect(measure(line, layout.size)).toBeLessThanOrEqual(700);
    expect(layout.size).toBeGreaterThan(fitFontSize((s) => measure(name, s), 60, 700, 20));
  });

  it("never wraps a single word, and keeps one line when it fits", () => {
    expect(layoutName("Supercalifragilisticexpialidocious", measure, 60, 700, 20).lines).toHaveLength(1);
    expect(layoutName("Ahmad Haddad", measure, 60, 700, 20)).toEqual({ lines: ["Ahmad Haddad"], size: 60 });
  });
});

/* --------------------------- template choice --------------------------- */

describe("chooseCardTemplate", () => {
  const t = (id: string, language: "EN" | "AR", isActive: boolean, cardEnabled: boolean, age = 0) => ({ id, language, isActive, cardEnabled, createdAt: new Date(1000 + age), cardImageUrl: "", cardConfig: "" });
  it("prefers the active card template of the language, then falls back to any card template", () => {
    const list = [t("en_old", "EN", false, true, 0), t("en_active", "EN", true, true, 5), t("ar_active_nocard", "AR", true, false), t("ar_card", "AR", false, true, 9)];
    expect(chooseCardTemplate(list, "EN")?.id).toBe("en_active");
    expect(chooseCardTemplate(list, "AR")?.id).toBe("ar_card");
    expect(chooseCardTemplate([t("x", "EN", true, false)], "AR")).toBeNull();
    expect(chooseCardTemplate([t("en_active", "EN", true, true)], "AR")?.id).toBe("en_active");
  });
  it("builds the public card URL and the link line", () => {
    expect(cardUrlFor("https://lorajo.org/", "tok")).toBe("https://lorajo.org/api/invite-card/tok");
    expect(cardLinkLine("AR", "https://x/y")).toContain("https://x/y");
    expect(cardLinkLine("EN", "https://x/y")).toMatch(/invitation card/);
  });
});

/* ------------------------------ public route ------------------------------ */

const TOKEN = "abcdefghijklmnopqrstuvwx";
let n = 0;
const req = (url: string) => new NextRequest(url, { headers: { "x-forwarded-for": `10.9.${Math.floor(++n / 250)}.${n % 250}` } });

describe("GET /api/invite-card/[token]", () => {
  const route = () => import("@/app/api/invite-card/[token]/route");
  const call = async (token: string) => (await route()).GET(req(`http://x/api/invite-card/${token}`), { params: Promise.resolve({ token }) });

  beforeEach(() => {
    h.prisma = {
      invitee: { findUnique: vi.fn().mockResolvedValue(null) },
      inviteTemplate: { findMany: vi.fn().mockResolvedValue([]) },
    };
  });

  it("gives a generic 404 for malformed tokens without touching the database", async () => {
    const res = await call("short");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect((h.prisma!.invitee as { findUnique: ReturnType<typeof vi.fn> }).findUnique).not.toHaveBeenCalled();
  });

  it("gives 404 for unknown tokens and for draft events", async () => {
    expect((await call(TOKEN)).status).toBe(404);
    (h.prisma!.invitee as { findUnique: ReturnType<typeof vi.fn> }).findUnique.mockResolvedValue({ name: "A", language: "AR", event: { status: "DRAFT" } });
    expect((await call(TOKEN)).status).toBe(404);
  });

  it("renders the street card even when no template has the card switched on (every guest has a card)", async () => {
    const { loadCanvas } = await import("@/lib/invite-card");
    if (!(await loadCanvas())) return;
    (h.prisma!.invitee as { findUnique: ReturnType<typeof vi.fn> }).findUnique.mockResolvedValue({
      name: "A",
      language: "AR",
      event: { status: "OPEN", title: "Walk", titleAr: "مسيرة", startsAt: new Date("2026-03-14T15:00:00Z"), location: "Amman", locationAr: "", details: "", detailsAr: "", cardImage: "" },
    });
    const res = await call(TOKEN);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(Number(res.headers.get("content-length"))).toBeGreaterThan(20_000);
  }, 30_000);
});

/* ------------------------------ admin routes ------------------------------ */

describe("admin card routes require a session", () => {
  it("card-preview and the per-guest download give 401 without a session", async () => {
    h.session = null;
    h.prisma = { adminUser: { findUnique: vi.fn() } };
    const preview = await import("@/app/api/admin/invitations/card-preview/route");
    expect((await preview.GET(req("http://x/api/admin/invitations/card-preview?name=A"))).status).toBe(401);
    const download = await import("@/app/api/admin/invitations/events/[id]/invitees/[inviteeId]/card/route");
    expect((await download.GET(req("http://x/api/admin/x"), { params: Promise.resolve({ id: "abcdef123456", inviteeId: "abcdef123456" }) })).status).toBe(401);
    expect((h.prisma.adminUser as { findUnique: ReturnType<typeof vi.fn> }).findUnique).not.toHaveBeenCalled();
  });
});

/* -------------------------------- send path -------------------------------- */

describe("send path uses the personalised card", () => {
  const EVENT = { id: "ev1", title: "Walk", titleAr: "", startsAt: null, location: "", locationAr: "", details: "", detailsAr: "", cardImage: "", status: "OPEN" };
  const tplCard = { id: "tpl_card_abcdef", body: "Hi {{name}}", mediaUrl: "https://img.example.org/static.png", mediaDriveId: "", mediaName: "static.png", mediaMimeType: "image/png", cardEnabled: true, cardImageUrl: "", cardConfig: '{"x":80}' };
  const tplStatic = { ...tplCard, id: "tpl_static_abcde", cardEnabled: false };
  const messages = [
    { id: "msg_1_abcdef", status: "READY", invitee: { id: "inv_1_abcdef", name: "سارة خوري", phone: "962790000001", token: TOKEN, language: "AR" }, template: tplCard },
    { id: "msg_2_abcdef", status: "READY", invitee: { id: "inv_2_abcdef", name: "Guest 2", phone: "962790000002", token: TOKEN, language: "EN" }, template: tplStatic },
  ];
  function prisma() {
    const rows = new Map(messages.map((m) => [m.id, { ...m } as Record<string, unknown>]));
    return {
      rows,
      inviteEvent: { findUnique: vi.fn().mockResolvedValue(EVENT), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      inviteMessage: {
        findMany: vi.fn().mockResolvedValue(messages),
        update: vi.fn(async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = rows.get(args.where.id)!;
          if (typeof args.data.status === "string") row.status = args.data.status;
          if (typeof args.data.error === "string") row.error = args.data.error;
          return row;
        }),
      },
      invitee: { update: vi.fn().mockResolvedValue({}) },
    };
  }
  const sender = (): InviteSender => ({ id: "personal", throttleMs: 0, isConfigured: () => true, send: vi.fn(async () => ({ providerMessageId: "id" })), status: vi.fn(), start: vi.fn() }) as unknown as InviteSender;
  const base = (s: InviteSender, over: Partial<SendDeps>): SendDeps => ({ sender: s, provider: "personal", baseUrl: "https://lorajo.org", secrets: [], sleep: vi.fn().mockResolvedValue(undefined), ...over });

  it("renders the guest's card for card templates and keeps the static image for the others", async () => {
    const p = prisma();
    const s = sender();
    const renderCard = vi.fn(async (args: { name: string }) => ({ bytes: Buffer.from(`card:${args.name}`), mimeType: "image/jpeg", name: "invitation.jpg" }));
    const loadMedia = vi.fn().mockResolvedValue({ bytes: Buffer.from("static"), mimeType: "image/png", name: "static.png", url: tplStatic.mediaUrl });
    const r = await sendMessages(p as never, "ev1", messages.map((m) => m.id), base(s, { renderCard, loadMedia }));
    expect(r).toMatchObject({ sent: 2, failed: 0 });
    expect(renderCard).toHaveBeenCalledTimes(1);
    expect(renderCard.mock.calls[0][0]).toMatchObject({ name: "سارة خوري", language: "AR", imageSource: "", config: { x: 80 }, event: { title: "Walk" } });
    // The static image of the card template is never loaded.
    expect(loadMedia).toHaveBeenCalledTimes(1);
    const calls = (s.send as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls[0][0].media.bytes.toString()).toBe("card:سارة خوري");
    expect(calls[0][0].media.mimeType).toBe("image/jpeg");
    expect(calls[1][0].media.bytes.toString()).toBe("static");
  });

  it("the event's own background overrides the template's, and a guest without a template still gets the default card", async () => {
    const p = prisma();
    p.inviteEvent.findUnique.mockResolvedValue({ ...EVENT, cardImage: "builtin:imshi" });
    const third = { ...messages[1], id: "msg_3_abcdef", template: null };
    p.rows.set(third.id, { ...third } as Record<string, unknown>);
    p.inviteMessage.findMany.mockResolvedValue([messages[0], third]);
    const s = sender();
    const renderCard = vi.fn(async (args: { name: string }) => ({ bytes: Buffer.from(`card:${args.name}`), mimeType: "image/jpeg", name: "invitation.jpg" }));
    const r = await sendMessages(p as never, "ev1", ["msg_1_abcdef", "msg_3_abcdef"], base(s, { renderCard, loadMedia: vi.fn() }));
    expect(r).toMatchObject({ sent: 2, failed: 0 });
    expect(renderCard).toHaveBeenCalledTimes(2);
    expect(renderCard.mock.calls[0][0]).toMatchObject({ imageSource: "builtin:imshi" });
    expect(renderCard.mock.calls[1][0]).toMatchObject({ imageSource: "builtin:imshi", name: "Guest 2", config: DEFAULT_CARD_CONFIG });
  });

  it("fails only that message when the card cannot be rendered", async () => {
    const p = prisma();
    const s = sender();
    const renderCard = vi.fn().mockRejectedValue(new Error("font missing"));
    const loadMedia = vi.fn().mockResolvedValue({ bytes: Buffer.from("static"), mimeType: "image/png", name: "static.png", url: tplStatic.mediaUrl });
    const r = await sendMessages(p as never, "ev1", messages.map((m) => m.id), base(s, { renderCard, loadMedia }));
    expect(r).toMatchObject({ sent: 1, failed: 1 });
    expect(p.rows.get("msg_1_abcdef")!.status).toBe("FAILED");
    expect(String(p.rows.get("msg_1_abcdef")!.error)).toMatch(/card could not be rendered/);
    expect(s.send).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------ rendering smoke ------------------------------ */

describe("renderer smoke test", () => {
  it("draws an Arabic name on the built-in poster and returns a PNG", async () => {
    const { loadCanvas, renderInviteCard, cardFileName } = await import("@/lib/invite-card");
    const mod = await loadCanvas();
    if (!mod) {
      console.warn("@napi-rs/canvas is not available on this platform; skipping the render smoke test");
      return;
    }
    const card = await renderInviteCard({ imageSource: "builtin:imshi", name: "أحمد حدّاد", language: "AR", format: "png" });
    expect(card.layout).toBe("name");
    expect(card.bytes.length).toBeGreaterThan(10_000);
    expect(card.bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(card.width).toBe(1080);
    expect(card.nameSizePx).toBeCloseTo((card.width * DEFAULT_CARD_CONFIG.nameSize) / 100, 0);
    // The name must change the pixels: a different name gives a different image.
    const other = await renderInviteCard({ imageSource: "builtin:imshi", name: "سارة خوري", language: "AR", format: "png" });
    expect(other.bytes.equals(card.bytes)).toBe(false);
    const jpeg = await renderInviteCard({ imageSource: "builtin:imshi", name: "Sarah Khoury", language: "EN", format: "jpeg" });
    expect(jpeg.mimeType).toBe("image/jpeg");
    expect(jpeg.bytes[0]).toBe(0xff);
    expect(cardFileName('سارة/خوري:"x"')).toEqual({ ascii: "x.png", utf8: encodeURIComponent("سارة خوري x.png") });
  }, 30_000);
});

describe("renderer: street card with the full layout", () => {
  const event = { title: "Luweibdeh Spring Walk", titleAr: "مسيرة اللويبدة الربيعية", startsAt: new Date("2026-03-14T15:00:00Z"), location: "Paris Square, Amman", locationAr: "دوار باريس، عمّان", details: "Dress code: smart casual", detailsAr: "" };
  it("defaults to the street background, 1080 px wide, portrait, and changes with the event wording and the options", async () => {
    const { loadCanvas, renderInviteCard } = await import("@/lib/invite-card");
    if (!(await loadCanvas())) return;
    const ar = await renderInviteCard({ name: "رنا الفاعوري", language: "AR", event, format: "jpeg" });
    expect(ar.layout).toBe("full");
    expect(ar.width).toBe(1080);
    expect(ar.height).toBeGreaterThan(ar.width);
    expect(ar.mimeType).toBe("image/jpeg");
    expect(ar.bytes.length).toBeLessThan(700_000);
    const en = await renderInviteCard({ name: "Rana Faouri", language: "EN", event, format: "jpeg" });
    expect(en.bytes.equals(ar.bytes)).toBe(false);
    const noDetails = await renderInviteCard({ name: "Rana Faouri", language: "EN", event, config: { showDetails: false, showLogo: false }, format: "jpeg" });
    expect(noDetails.bytes.equals(en.bytes)).toBe(false);
    const explicit = await renderInviteCard({ imageSource: "builtin:street", name: "Rana Faouri", language: "EN", event, format: "jpeg" });
    expect(explicit.height).toBe(en.height);
    // Without an event the card still renders (name, prefix, footer only).
    const bare = await renderInviteCard({ name: "Rana Faouri", language: "EN", format: "png" });
    expect(bare.bytes.length).toBeGreaterThan(10_000);
  }, 60_000);
});
