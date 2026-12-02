import { describe, expect, it } from "vitest";

import { BUILTIN_CARD_IMAGE, BUILTIN_IMSHI, BUILTIN_STREET, builtinCardImage, cardLayoutFor, normalizeCardConfig, resolveCardImage } from "@/lib/invite-card-config";
import { cardSourceOf } from "@/lib/invite-card-data";
import { CARD_COPY, cardDate, cardEventText, cardTime, cleanCardText, hasArabic, isolateNumbers, wrapText } from "@/lib/invite-card-text";
import { pickEventData } from "@/lib/invite-events";
import { parseCardImageSource } from "@/lib/invite-templates";

describe("card date and time, per language, Amman time", () => {
  const at = "2026-03-14T15:00:00.000Z"; // 18:00 in Amman
  it("formats the full weekday, day, month and year", () => {
    expect(cardDate(at, "EN")).toBe("Saturday, 14 March 2026");
    expect(cardDate(at, "AR")).toBe("السبت، 14 آذار 2026");
    expect(cardDate(null, "EN")).toBe("");
    expect(cardDate("garbage", "AR")).toBe("");
  });
  it("formats a 12 hour time with am/pm or ص/م", () => {
    expect(cardTime(at, "EN")).toBe("6:00 pm");
    expect(cardTime(at, "AR")).toBe("6:00 م");
    expect(cardTime("2026-03-14T07:30:00.000Z", "EN")).toBe("10:30 am");
    expect(cardTime("2026-03-14T07:30:00.000Z", "AR")).toBe("10:30 ص");
    expect(cardTime(new Date("2026-03-14T21:00:00.000Z"), "EN")).toBe("12:00 am");
  });
  it("picks the language's wording with English fallback and splits date and time", () => {
    const ev = { title: "Walk", titleAr: "مسيرة", startsAt: at, location: "Amman", locationAr: "", details: "Dress code", detailsAr: "" };
    expect(cardEventText(ev, "AR")).toEqual({ title: "مسيرة", date: "السبت، 14 آذار 2026", time: "6:00 م", location: "Amman", details: "Dress code" });
    expect(cardEventText({ ...ev, details: undefined }, "EN")).toMatchObject({ title: "Walk", details: "" });
  });
});

describe("wrapping and text cleaning", () => {
  const measure = (s: string) => s.length * 10;
  it("wraps greedily on spaces within the width", () => {
    expect(wrapText("Paris Square Jabal Al-Luweibdeh Amman", measure, 200, 3)).toEqual(["Paris Square Jabal", "Al-Luweibdeh Amman"]);
    expect(wrapText("   ", measure, 200, 2)).toEqual([]);
    expect(wrapText("one", measure, 5, 2)).toEqual(["one"]);
  });
  it("caps the number of lines and ends the last one with an ellipsis", () => {
    const lines = wrapText("a b c d e f g h i j k l m n o p", measure, 50, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
    expect(measure(lines[1])).toBeLessThanOrEqual(50);
  });
  it("detects Arabic, isolates spaced numbers in right-to-left text only, and cleans control characters", () => {
    expect(hasArabic("Ahmad")).toBe(false);
    expect(hasArabic("أحمد")).toBe(true);
    expect(isolateNumbers("للاستفسار 079 123 4567", true)).toBe("للاستفسار ⁦079 123 4567⁩");
    expect(isolateNumbers("Call 079 123 4567", false)).toBe("Call 079 123 4567");
    expect(isolateNumbers("عام 2026", true)).toBe("عام 2026");
    expect(cleanCardText("A\u0000B\n  C", 3)).toBe("A B");
  });
  it("has the association footer and the prefix in both languages", () => {
    expect(CARD_COPY.AR.footer).toBe("جمعية سكان جبل اللويبدة القدامى");
    expect(CARD_COPY.EN.footer).toBe("Luweibdeh Old Residents Association");
    expect(CARD_COPY.AR.prefix).toBe("دعوة خاصة إلى");
    expect(CARD_COPY.EN.prefix).toBe("A personal invitation for");
  });
});

describe("built-in image resolution and layout", () => {
  it("maps stored values to the built-ins; '' is the street card; the old poster path still means the poster", () => {
    expect(builtinCardImage("")).toBe("street");
    expect(builtinCardImage(BUILTIN_STREET)).toBe("street");
    expect(builtinCardImage(BUILTIN_IMSHI)).toBe("imshi");
    expect(builtinCardImage(BUILTIN_CARD_IMAGE)).toBe("imshi");
    expect(builtinCardImage("https://img.example.org/a.jpg")).toBeNull();
    expect(builtinCardImage("1AbCdEfGhIjKlMnOpQrStUvWxYz")).toBeNull();
  });
  it("the poster keeps the name-only layout, everything else gets the full layout", () => {
    expect(cardLayoutFor(BUILTIN_IMSHI)).toBe("name");
    expect(cardLayoutFor("")).toBe("full");
    expect(cardLayoutFor(BUILTIN_STREET)).toBe("full");
    expect(cardLayoutFor("https://img.example.org/a.jpg")).toBe("full");
  });
  it("the event's choice overrides the template's, '' follows the template", () => {
    expect(resolveCardImage("", "")).toBe("");
    expect(resolveCardImage("", BUILTIN_IMSHI)).toBe(BUILTIN_IMSHI);
    expect(resolveCardImage(BUILTIN_STREET, BUILTIN_IMSHI)).toBe(BUILTIN_STREET);
    expect(resolveCardImage("https://img.example.org/a.jpg", "")).toBe("https://img.example.org/a.jpg");
    expect(resolveCardImage(null, undefined)).toBe("");
  });
  it("cardSourceOf applies the override and falls back to the defaults with no template", () => {
    const t = { id: "t1", language: "AR" as const, isActive: true, createdAt: new Date(), cardEnabled: true, cardImageUrl: BUILTIN_IMSHI, cardConfig: '{"showLogo":false}' };
    expect(cardSourceOf(t, { cardImage: "" })).toMatchObject({ templateId: "t1", imageSource: BUILTIN_IMSHI, config: { showLogo: false } });
    expect(cardSourceOf(t, { cardImage: BUILTIN_STREET })).toMatchObject({ imageSource: BUILTIN_STREET });
    expect(cardSourceOf(null, { cardImage: "" })).toMatchObject({ templateId: null, imageSource: "", config: { showLogo: true, showDetails: true } });
  });
  it("parses the stored source values and the new config switches", () => {
    expect(parseCardImageSource("")).toBe("");
    expect(parseCardImageSource(" builtin:street ")).toBe(BUILTIN_STREET);
    expect(parseCardImageSource(BUILTIN_CARD_IMAGE)).toBe(BUILTIN_IMSHI);
    expect(() => parseCardImageSource("builtin:other")).toThrow();
    expect(normalizeCardConfig({ showLogo: false, showDetails: "no" })).toMatchObject({ showLogo: false, showDetails: true });
  });
  it("event picker accepts details and the card background, and rejects bad values", () => {
    const d = pickEventData({ details: " Dress code ", detailsAr: "اللباس", cardImage: "builtin:imshi" }, "update");
    expect(d).toEqual({ details: "Dress code", detailsAr: "اللباس", cardImage: BUILTIN_IMSHI });
    expect(pickEventData({ cardImage: "" }, "update").cardImage).toBe("");
    expect(() => pickEventData({ cardImage: "http://insecure.example.org/a.jpg" }, "update")).toThrow(/https/);
    expect(() => pickEventData({ details: "x".repeat(301) }, "update")).toThrow();
  });
});
