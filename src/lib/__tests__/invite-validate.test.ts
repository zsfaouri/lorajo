import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api-helpers";
import { parseIdList, str } from "@/lib/invite-api";
import { pickEventData } from "@/lib/invite-events";
import { pickInviteeData } from "@/lib/invite-invitees";

const status = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ApiError ? e.status : -1;
  }
  return 0;
};

describe("request validation", () => {
  it("pickInviteeData only returns allowed fields and normalizes the phone", () => {
    const d = pickInviteeData({ name: " Ahmad  Khalil ", phone: "0791234567", language: "AR", token: "evil", id: "evil", eventId: "evil", __proto__: { x: 1 } }, "create");
    expect(d).toEqual({ name: "Ahmad Khalil", phone: "962791234567", language: "AR" });
    expect(d).not.toHaveProperty("token");
  });
  it("requires name and a contact on create", () => {
    expect(status(() => pickInviteeData({ phone: "0791234567" }, "create"))).toBe(400);
    expect(status(() => pickInviteeData({ name: "A" }, "create"))).toBe(400);
  });
  it("rejects bad types, lengths and values", () => {
    expect(status(() => pickInviteeData({ name: 5 }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ name: "x".repeat(121) }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ phone: "abc" }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ email: "nope" }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ language: "FR" }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ partySize: 11 }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ partySize: "2" }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ rsvp: "MAYBE" }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({ note: "n".repeat(301) }, "update"))).toBe(400);
    expect(status(() => pickInviteeData({}, "update"))).toBe(400);
  });
  it("sets and clears sent state", () => {
    expect(pickInviteeData({ sent: true, sentVia: "EMAIL" }, "update")).toMatchObject({ sentVia: "EMAIL" });
    expect(pickInviteeData({ sent: false }, "update")).toEqual({ sentAt: null, sentVia: null });
  });
  it("pickEventData ignores unknown fields and validates", () => {
    expect(pickEventData({ title: "Gala", status: "OPEN", id: "x", createdAt: "x" }, "create")).toEqual({ title: "Gala", status: "OPEN" });
    expect(status(() => pickEventData({}, "create"))).toBe(400);
    expect(status(() => pickEventData({ title: "x", status: "LIVE" }, "create"))).toBe(400);
    expect(status(() => pickEventData({ title: "x", startsAt: "not a date" }, "create"))).toBe(400);
    expect(pickEventData({ startsAt: null }, "update")).toEqual({ startsAt: null });
  });
  it("parseIdList and str guard input", () => {
    expect(parseIdList(["abcdef", "abcdef", "ghijkl"], "ids")).toEqual(["abcdef", "ghijkl"]);
    expect(status(() => parseIdList([], "ids"))).toBe(400);
    expect(status(() => parseIdList(["a b c d e f"], "ids"))).toBe(400);
    expect(status(() => parseIdList("abc", "ids"))).toBe(400);
    expect(status(() => str({ a: "bad\u0000char" }, "a", { max: 10 }))).toBe(400);
  });
});
