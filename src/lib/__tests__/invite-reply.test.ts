import { createHmac } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { applyInboundReply, extractMetaMessages, isSafeChallenge, normalizeReplyText, parseReply, verifyMetaSignature } from "@/lib/invite-reply";

describe("parseReply: English", () => {
  it.each([
    ["yes", "YES"], ["YES", "YES"], ["Yes!", "YES"], ["  y ", "YES"], ["1", "YES"], ["confirm", "YES"], ["I will attend", "YES"], ["Yes, see you there", "YES"],
    ["no", "NO"], ["No.", "NO"], ["N", "NO"], ["2", "NO"], ["not attending", "NO"], ["Sorry, can't attend", "NO"], ["decline", "NO"],
  ])("%s -> %s", (text, expected) => {
    expect(parseReply(text)).toBe(expected);
  });
});

describe("parseReply: Arabic", () => {
  it.each([
    ["نعم", "YES"], ["حاضر", "YES"], ["حاضرة", "YES"], ["أكيد", "YES"], ["ساحضر ان شاء الله", "YES"], ["١", "YES"], ["موافق", "YES"],
    ["لا", "NO"], ["كلا", "NO"], ["اعتذر", "NO"], ["أعتذر", "NO"], ["معتذر", "NO"], ["معتذرة", "NO"], ["لن أحضر", "NO"], ["غير حاضر", "NO"], ["٢", "NO"],
  ])("%s -> %s", (text, expected) => {
    expect(parseReply(text)).toBe(expected);
  });
  it("normalises diacritics, tatweel, hamza forms and Arabic-Indic digits", () => {
    expect(normalizeReplyText("نَعَـم")).toBe("نعم");
    expect(normalizeReplyText("أإآ")).toBe("ااا");
    expect(normalizeReplyText("١٢")).toBe("12");
  });
});

describe("parseReply: things that are not an answer", () => {
  it.each(["", "   ", "hello", "what time?", "thanks", "10", "yesterday", "nothing", "مرحبا"])("%j is ignored", (text) => {
    expect(parseReply(text)).toBe("");
  });
  it("checks NO before YES so 'not attending' is never YES", () => {
    expect(parseReply("not attending")).toBe("NO");
    expect(parseReply("غير حاضر")).toBe("NO");
  });
  it("ignores very long text and non-strings", () => {
    expect(parseReply("yes ".repeat(300))).toBe("");
    // @ts-expect-error runtime guard
    expect(parseReply(undefined)).toBe("");
  });
});

describe("extractMetaMessages", () => {
  const wrap = (messages: unknown[]) => ({ entry: [{ changes: [{ value: { messages } }] }] });
  it("reads text, template button and interactive button replies", () => {
    const out = extractMetaMessages(
      wrap([
        { from: "962791111111", type: "text", text: { body: "نعم" } },
        { from: "962792222222", type: "button", button: { text: "Not attending", payload: "NO" } },
        { from: "962793333333", type: "interactive", interactive: { button_reply: { id: "YES", title: "Attending" } } },
        { from: "962794444444", type: "image" },
        { type: "text", text: { body: "no sender" } },
      ]),
    );
    expect(out).toEqual([
      { from: "962791111111", text: "نعم" },
      { from: "962792222222", text: "NO" },
      { from: "962793333333", text: "YES" },
    ]);
  });
  it("ignores status callbacks, junk and wrong types", () => {
    expect(extractMetaMessages({ entry: [{ changes: [{ value: { statuses: [{ id: "x" }] } }] }] })).toEqual([]);
    expect(extractMetaMessages(null)).toEqual([]);
    expect(extractMetaMessages({ entry: "x" })).toEqual([]);
    expect(extractMetaMessages(wrap([{ from: 5, text: { body: 7 } }]))).toEqual([]);
  });
  it("caps the number of messages processed per request", () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ from: `96279${String(i).padStart(7, "0")}`, text: { body: "yes" } }));
    expect(extractMetaMessages(wrap(many)).length).toBe(50);
  });
});

describe("verifyMetaSignature", () => {
  const secret = "app-secret-0123456789";
  const body = JSON.stringify({ entry: [] });
  const sig = (b: string, s = secret) => `sha256=${createHmac("sha256", s).update(b).digest("hex")}`;
  it("accepts a correct signature", () => {
    expect(verifyMetaSignature(body, sig(body), secret)).toBe(true);
  });
  it("rejects wrong secret, tampered body, missing or malformed header, and empty secret", () => {
    expect(verifyMetaSignature(body, sig(body, "other-secret-xxxx"), secret)).toBe(false);
    expect(verifyMetaSignature(body + " ", sig(body), secret)).toBe(false);
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zz", secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha1=" + "a".repeat(40), secret)).toBe(false);
    expect(verifyMetaSignature(body, sig(body), "")).toBe(false);
  });
  it("only numeric challenges are echoed", () => {
    expect(isSafeChallenge("1158201444")).toBe(true);
    expect(isSafeChallenge("<script>")).toBe(false);
    expect(isSafeChallenge(null)).toBe(false);
    expect(isSafeChallenge("")).toBe(false);
  });
});

function fakePrisma(matches: { id: string; eventId: string }[]) {
  return {
    invitee: { findMany: vi.fn().mockResolvedValue(matches), update: vi.fn().mockResolvedValue({}) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
}
type P = Parameters<typeof applyInboundReply>[0];

describe("applyInboundReply", () => {
  it("updates exactly one invitee on an exact phone match of an OPEN event", async () => {
    const p = fakePrisma([{ id: "inv1", eventId: "ev1" }]);
    const r = await applyInboundReply(p as unknown as P, { phone: "962791234567", text: "نعم", source: "meta" });
    expect(r).toEqual({ outcome: "updated", answer: "YES" });
    expect(p.invitee.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { phone: "962791234567", event: { status: "OPEN" } } }));
    expect(p.invitee.update).toHaveBeenCalledWith({ where: { id: "inv1" }, data: expect.objectContaining({ rsvp: "YES", respondedAt: expect.any(Date) }) });
  });
  it("normalises local formats to the stored digits", async () => {
    const p = fakePrisma([{ id: "inv1", eventId: "ev1" }]);
    await applyInboundReply(p as unknown as P, { phone: "0791234567", text: "no", source: "bridge" });
    expect(p.invitee.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { phone: "962791234567", event: { status: "OPEN" } } }));
    expect(p.invitee.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ rsvp: "NO" }) }));
  });
  it("does nothing when the number is invited to more than one open event, and records it", async () => {
    const p = fakePrisma([{ id: "a", eventId: "ev1" }, { id: "b", eventId: "ev2" }]);
    const r = await applyInboundReply(p as unknown as P, { phone: "962791234567", text: "yes", source: "meta" });
    expect(r.outcome).toBe("ambiguous");
    expect(p.invitee.update).not.toHaveBeenCalled();
    const audit = p.auditLog.create.mock.calls[0][0].data;
    expect(audit.action).toBe("WHATSAPP_RSVP_AMBIGUOUS");
    expect(JSON.stringify(audit)).not.toContain("962791234567");
  });
  it("ignores unknown numbers, non-answers and invalid numbers without touching data", async () => {
    const none = fakePrisma([]);
    expect((await applyInboundReply(none as unknown as P, { phone: "962799999999", text: "yes", source: "meta" })).outcome).toBe("no_match");
    expect((await applyInboundReply(none as unknown as P, { phone: "962799999999", text: "hello", source: "meta" })).outcome).toBe("no_intent");
    expect(none.invitee.findMany).toHaveBeenCalledTimes(1);
    expect((await applyInboundReply(none as unknown as P, { phone: "abc", text: "yes", source: "meta" })).outcome).toBe("invalid_phone");
    expect(none.invitee.update).not.toHaveBeenCalled();
  });
});
