import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RsvpForm } from "@/app/rsvp/[token]/rsvp-form";

/**
 * Server-rendered order of the guest page: the card is the whole first screen,
 * the two answer buttons come directly beneath it, and nothing else sits above
 * them. Rendered with react-dom/server (no browser), the same markup Next sends.
 */
const base = {
  token: "abcdefghijklmnopqrstuvwx",
  guestName: "Rana Faouri",
  eventTitle: "Luweibdeh Spring Walk",
  eventDate: "Saturday, 14 March 2026",
  eventTime: "6:00 pm",
  eventLocation: "Paris Square, Amman",
  eventDetails: "",
  closed: false,
  cardUrl: "/api/invite-card/abcdefghijklmnopqrstuvwx",
  initial: { rsvp: "PENDING" as const, partySize: 1, note: "", respondedAt: null },
};

function order(html: string, needles: string[]): number[] {
  return needles.map((n) => html.indexOf(n));
}

describe("guest page first screen", () => {
  it("English: card image, then Attending and Not attending, then save link and the facts; nothing else above the buttons", () => {
    const html = renderToStaticMarkup(<RsvpForm {...base} language="EN" />);
    const idx = order(html, ['<img src="/api/invite-card/', ">Attending<", ">Not attending<", ">Save invitation<", "Saturday, 14 March 2026 · 6:00 pm · Paris Square, Amman"]);
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    // Before the first button there is only the card: no heading, no paragraph of text.
    const aboveButtons = html.slice(0, idx[1]);
    expect(aboveButtons).not.toMatch(/<h1|<p[ >]|Hello|invited/);
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('lang="en"');
    expect(html).toContain("max-height:82vh");
    expect(html).toContain("object-fit:contain");
    expect(html).toContain("background:#0b0f14");
    expect(html).toContain("#01963c");
    expect(html).not.toContain(String.fromCharCode(0x2014));
  });

  it("Arabic: right to left with the Arabic button labels in the same order", () => {
    const html = renderToStaticMarkup(<RsvpForm {...base} language="AR" guestName="رنا الفاعوري" />);
    const idx = order(html, ['<img src="/api/invite-card/', ">سأحضر<", ">أعتذر عن الحضور<", ">حفظ الدعوة<"]);
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('lang="ar"');
  });

  it("an answered guest sees the confirmation with the recorded time instead of the buttons, and can change it", () => {
    const html = renderToStaticMarkup(<RsvpForm {...base} language="EN" initial={{ rsvp: "YES", partySize: 2, note: "", respondedAt: "2026-03-01T10:00:00.000Z" }} />);
    expect(html).toContain("You are attending.");
    expect(html).toContain("Recorded 1 March");
    expect(html).not.toContain(">Attending<");
    expect(html).toContain("How many guests, including you");
    expect(html).toContain(">Change my answer<");
    expect(html.indexOf('<img src="/api/invite-card/')).toBeLessThan(html.indexOf("You are attending."));
  });

  it("a link with ?response=YES shows the recording state first (the browser then records it)", () => {
    const html = renderToStaticMarkup(<RsvpForm {...base} language="EN" preselect="YES" />);
    expect(html).toContain("Recording your answer...");
    expect(html).not.toContain(">Attending<");
  });

  it("a closed event shows no buttons and the closed notice", () => {
    const html = renderToStaticMarkup(<RsvpForm {...base} language="EN" closed />);
    expect(html).not.toContain(">Attending<");
    expect(html).toContain("Responses for this event are now closed");
  });
});
