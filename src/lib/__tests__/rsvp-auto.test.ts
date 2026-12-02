import { describe, expect, it } from "vitest";

import { parseResponseParam, shouldAutoRecord } from "@/lib/rsvp-auto";

describe("parseResponseParam", () => {
  it("accepts YES and NO in any case, first value of an array", () => {
    expect(parseResponseParam("YES")).toBe("YES");
    expect(parseResponseParam("no")).toBe("NO");
    expect(parseResponseParam(" yes ")).toBe("YES");
    expect(parseResponseParam(["NO", "YES"])).toBe("NO");
  });
  it("ignores anything else", () => {
    for (const v of ["", "maybe", "1", "true", undefined, null, []]) expect(parseResponseParam(v as string | string[] | null | undefined)).toBeNull();
  });
});

describe("shouldAutoRecord (links from the WhatsApp message)", () => {
  it("records a first answer from either link", () => {
    expect(shouldAutoRecord({ response: "YES", current: "PENDING", closed: false })).toBe(true);
    expect(shouldAutoRecord({ response: "NO", current: "PENDING", closed: false })).toBe(true);
  });
  it("records when the link carries a different answer than the one on file", () => {
    expect(shouldAutoRecord({ response: "NO", current: "YES", closed: false })).toBe(true);
    expect(shouldAutoRecord({ response: "YES", current: "NO", closed: false })).toBe(true);
  });
  it("does nothing when the same link is opened again", () => {
    expect(shouldAutoRecord({ response: "YES", current: "YES", closed: false })).toBe(false);
    expect(shouldAutoRecord({ response: "NO", current: "NO", closed: false })).toBe(false);
  });
  it("never records without a response parameter (plain rsvp_link)", () => {
    expect(shouldAutoRecord({ response: null, current: "PENDING", closed: false })).toBe(false);
    expect(shouldAutoRecord({ response: null, current: "YES", closed: false })).toBe(false);
  });
  it("never records once the event is closed", () => {
    expect(shouldAutoRecord({ response: "YES", current: "PENDING", closed: true })).toBe(false);
    expect(shouldAutoRecord({ response: "NO", current: "YES", closed: true })).toBe(false);
  });
});
