import { describe, expect, it } from "vitest";

import { LIST_LABEL, guestsTotal, splitResponses } from "@/lib/invite-responses";

const g = (name: string, rsvp: "YES" | "NO" | "PENDING", partySize = 1, respondedAt: string | null = null) => ({ name, rsvp, partySize, respondedAt });

describe("Responses lists", () => {
  const guests = [
    g("Zaid", "YES", 3, "2026-12-02T10:00:00Z"),
    g("Amal", "YES", 1, "2026-12-02T12:00:00Z"),
    g("Basim", "NO", 1, "2026-12-01T09:00:00Z"),
    g("Dina", "PENDING", 4),
    g("Carla", "PENDING", 1),
    g("Yusuf", "YES", 2, null),
  ];

  it("puts every guest in exactly one list", () => {
    const lists = splitResponses(guests);
    expect(lists.YES.map((i) => i.name)).toEqual(["Amal", "Zaid", "Yusuf"]);
    expect(lists.NO.map((i) => i.name)).toEqual(["Basim"]);
    expect(lists.PENDING.map((i) => i.name)).toEqual(["Carla", "Dina"]);
    expect(lists.YES.length + lists.NO.length + lists.PENDING.length).toBe(guests.length);
  });

  it("latest answer first, no answer by name", () => {
    const lists = splitResponses(guests);
    expect(lists.YES[0].respondedAt).toBe("2026-12-02T12:00:00Z");
    expect(lists.YES.at(-1)?.respondedAt).toBeNull();
    expect(lists.PENDING.map((i) => i.name)).toEqual(["Carla", "Dina"]);
  });

  it("counts guests in total only for the attending list", () => {
    const lists = splitResponses(guests);
    expect(guestsTotal(lists.YES)).toBe(6);
    expect(guestsTotal(lists.NO)).toBe(0);
    expect(guestsTotal(lists.PENDING)).toBe(0);
    expect(guestsTotal([])).toBe(0);
  });

  it("labels have no em dash", () => {
    for (const label of Object.values(LIST_LABEL)) expect(label).not.toContain(String.fromCharCode(0x2014));
  });

  it("does not mutate the input", () => {
    const copy = guests.map((x) => ({ ...x }));
    splitResponses(guests);
    expect(guests).toEqual(copy);
  });
});
