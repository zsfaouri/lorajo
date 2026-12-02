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

const values = { name: "Ahmad", event: "Spring Gathering", date: "Friday", location: "Luweibdeh", rsvp_link: "https://lorajo.org/rsvp/abc", attending_link: "https://lorajo.org/rsvp/abc?response=YES", not_attending_link: "https://lorajo.org/rsvp/abc?response=NO", phone: "962791234567" };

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
  it("built-in templates offer both answers, in that order, and contain no em dash", () => {
    for (const body of Object.values(FALLBACK_TEMPLATES)) {
      for (const p of ["name", "event", "date", "location", "attending_link", "not_attending_link"]) expect(body).toContain(`{{${p}}}`);
      expect(body.indexOf("{{attending_link}}")).toBeLessThan(body.indexOf("{{not_attending_link}}"));
      expect(body).not.toContain(String.fromCharCode(0x2014));
    }
    expect(FALLBACK_TEMPLATES.EN).toContain("To reply, tap one link:\nAttending: {{attending_link}}\nNot attending: {{not_attending_link}}");
    expect(FALLBACK_TEMPLATES.AR).toContain("للرد اضغط على أحد الرابطين:\nسأحضر: {{attending_link}}\nأعتذر عن الحضور: {{not_attending_link}}");
  });
  it("renders both answer links from the built-in templates", () => {
    const en = renderTemplate(FALLBACK_TEMPLATES.EN, values);
    expect(en).toContain("Attending: https://lorajo.org/rsvp/abc?response=YES");
    expect(en).toContain("Not attending: https://lorajo.org/rsvp/abc?response=NO");
    expect(en).not.toContain("{{");
    const ar = renderTemplate(FALLBACK_TEMPLATES.AR, values);
    expect(ar).toContain("سأحضر: https://lorajo.org/rsvp/abc?response=YES");
    expect(ar).toContain("أعتذر عن الحضور: https://lorajo.org/rsvp/abc?response=NO");
    expect(ar).not.toContain("{{");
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

describe("second pass placeholders", () => {
  const invitee = { name: "Ahmad", phone: "962791234567", token: "AbCdEfGhIjKlMnOpQrStUvWx", language: "EN" as const };
  const event = { title: "Spring", titleAr: "", startsAt: null, location: "Hall", locationAr: "" };
  it("builds the plain and the attending and not attending links", async () => {
    const { templateValuesFor } = await import("@/lib/invite-template");
    const v = templateValuesFor(invitee, event, "https://lorajo.org/");
    expect(v.rsvp_link).toBe("https://lorajo.org/rsvp/AbCdEfGhIjKlMnOpQrStUvWx");
    expect(v.attending_link).toBe(`${v.rsvp_link}?response=YES`);
    expect(v.not_attending_link).toBe(`${v.rsvp_link}?response=NO`);
    expect(v.phone).toBe("962791234567");
  });
  it("supports the old and the new placeholders in one template", async () => {
    const { templateValuesFor, renderTemplate } = await import("@/lib/invite-template");
    const out = renderTemplate("{{name}} {{rsvp_link}} | {{attending_link}} | {{ not_attending_link }} | {{phone}}", templateValuesFor(invitee, event, "https://lorajo.org"));
    expect(out).toBe(
      "Ahmad https://lorajo.org/rsvp/AbCdEfGhIjKlMnOpQrStUvWx | https://lorajo.org/rsvp/AbCdEfGhIjKlMnOpQrStUvWx?response=YES | https://lorajo.org/rsvp/AbCdEfGhIjKlMnOpQrStUvWx?response=NO | 962791234567",
    );
  });
  it("a guest name cannot inject a placeholder or a link", async () => {
    const { templateValuesFor, renderTemplate } = await import("@/lib/invite-template");
    const out = renderTemplate("Hi {{name}} {{attending_link}}", templateValuesFor({ ...invitee, name: "{{not_attending_link}}" }, event, "https://lorajo.org"));
    expect(out.startsWith("Hi {{not_attending_link}} ")).toBe(true);
  });
  it("lists the new placeholders for the editor", async () => {
    const { PLACEHOLDERS } = await import("@/lib/invite-template");
    expect(PLACEHOLDERS).toEqual(expect.arrayContaining(["name", "event", "date", "location", "rsvp_link", "attending_link", "not_attending_link"]));
  });
});
