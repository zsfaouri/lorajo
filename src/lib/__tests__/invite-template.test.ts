import { describe, expect, it } from "vitest";

import {
  FALLBACK_TEMPLATES,
  buildWhatsAppUrl,
  eventValuesFor,
  formatEventDate,
  fromAmmanInputValue,
  renderTemplate,
  toAmmanInputValue,
} from "@/lib/invite-template";

const values = { name: "Ahmad", event: "Spring Gathering", date: "Friday", location: "Luweibdeh", rsvp_link: "https://lorajo.org/rsvp/abc" };

describe("renderTemplate", () => {
  it("fills every placeholder, with optional spaces", () => {
    expect(renderTemplate("Hi {{name}} {{ event }} {{date}} {{location}} {{rsvp_link}}", values)).toBe(
      "Hi Ahmad Spring Gathering Friday Luweibdeh https://lorajo.org/rsvp/abc",
    );
  });
  it("does not re-expand placeholders found inside values", () => {
    expect(renderTemplate("{{name}} {{rsvp_link}}", { ...values, name: "{{rsvp_link}}" })).toBe("{{rsvp_link}} https://lorajo.org/rsvp/abc");
  });
  it("leaves unknown placeholders alone", () => {
    expect(renderTemplate("{{unknown}} {{name}}", values)).toBe("{{unknown}} Ahmad");
  });
  it("built-in templates contain all placeholders and no em dash", () => {
    for (const body of Object.values(FALLBACK_TEMPLATES)) {
      for (const p of ["name", "event", "date", "location", "rsvp_link"]) expect(body).toContain(`{{${p}}}`);
      expect(body).not.toContain(String.fromCharCode(0x2014));
    }
  });
});

describe("buildWhatsAppUrl", () => {
  it("encodes the text and keeps only digits in the number", () => {
    const url = buildWhatsAppUrl("+962 79 123 4567", "Hello & welcome?\nLink: https://x.org/rsvp/a_b-c");
    expect(url).toBe("https://wa.me/962791234567?text=" + encodeURIComponent("Hello & welcome?\nLink: https://x.org/rsvp/a_b-c"));
    expect(url).not.toContain(" ");
    expect(url).toContain("%0A");
    expect(url).toContain("%26");
  });
  it("encodes Arabic text", () => {
    const url = buildWhatsAppUrl("962791234567", "مرحباً");
    expect(decodeURIComponent(url.split("text=")[1])).toBe("مرحباً");
  });
  it("opens the chat picker when there is no phone", () => {
    expect(buildWhatsAppUrl(null, "x")).toBe("https://wa.me/?text=x");
  });
});

describe("event date helpers", () => {
  it("round trips Amman wall time", () => {
    const iso = fromAmmanInputValue("2026-12-20T18:30");
    expect(iso).toBe("2026-12-20T15:30:00.000Z");
    expect(toAmmanInputValue(iso)).toBe("2026-12-20T18:30");
    expect(fromAmmanInputValue("garbage")).toBeNull();
  });
  it("formats in both languages", () => {
    expect(formatEventDate("2026-12-20T15:30:00.000Z", "EN")).toMatch(/20 December 2026/);
    expect(formatEventDate("2026-12-20T15:30:00.000Z", "AR")).toMatch(/2026/);
    expect(formatEventDate(null, "EN")).toBe("");
  });
  it("uses Arabic wording when present and falls back to English", () => {
    const ev = { title: "Gathering", titleAr: "لقاء", startsAt: null, location: "Amman", locationAr: "" };
    expect(eventValuesFor(ev, "AR")).toMatchObject({ event: "لقاء", location: "Amman" });
    expect(eventValuesFor(ev, "EN")).toMatchObject({ event: "Gathering", location: "Amman" });
  });
});
