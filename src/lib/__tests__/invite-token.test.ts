import { describe, expect, it } from "vitest";

import { generateInviteToken, isWellFormedToken } from "@/lib/invite-token";

describe("generateInviteToken", () => {
  it("is at least 22 URL-safe characters", () => {
    for (let i = 0; i < 200; i++) {
      const t = generateInviteToken();
      expect(t.length).toBeGreaterThanOrEqual(22);
      expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(isWellFormedToken(t)).toBe(true);
    }
  });
  it("is unique over 10,000 tokens and not sequential", () => {
    const seen = new Set<string>();
    let prev = "";
    let sharedPrefix = 0;
    for (let i = 0; i < 10_000; i++) {
      const t = generateInviteToken();
      seen.add(t);
      if (t.slice(0, 6) === prev.slice(0, 6)) sharedPrefix++;
      prev = t;
    }
    expect(seen.size).toBe(10_000);
    expect(sharedPrefix).toBeLessThan(5);
  });
  it("rejects malformed tokens", () => {
    for (const bad of ["", "short", "a".repeat(21), "a".repeat(65), "has space aaaaaaaaaaaaaaaaaaaaa", "../../etc/passwd/aaaaaaaa", null, 5, undefined]) {
      expect(isWellFormedToken(bad)).toBe(false);
    }
  });
});
