import type { LanguageValue } from "@/lib/invite-types";

/**
 * Pure text helpers for the full-layout invitation card (no native code), so
 * the wording, the date and time formatting and the wrapping rules are unit
 * tested without the Skia renderer.
 */

export const CARD_COPY: Record<LanguageValue, { prefix: string; footer: string; date: string; time: string; location: string; details: string; guest: string }> = {
  EN: {
    prefix: "A personal invitation for",
    footer: "Luweibdeh Old Residents Association",
    date: "Date",
    time: "Time",
    location: "Location",
    details: "Details",
    guest: "Our guest",
  },
  AR: {
    prefix: "دعوة خاصة إلى",
    footer: "جمعية سكان جبل اللويبدة القدامى",
    date: "التاريخ",
    time: "الوقت",
    location: "المكان",
    details: "تفاصيل",
    guest: "ضيفنا العزيز",
  },
};

const LOCALE: Record<LanguageValue, string> = { EN: "en-GB", AR: "ar-JO-u-nu-latn" };

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Saturday, 14 March 2026" / "السبت، 14 آذار 2026" in Amman time. */
export function cardDate(value: Date | string | null | undefined, language: LanguageValue): string {
  const d = toDate(value);
  if (!d) return "";
  return new Intl.DateTimeFormat(LOCALE[language], { timeZone: "Asia/Amman", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d);
}

/** "6:00 pm" / "6:00 م" in Amman time, 12 hour clock. */
export function cardTime(value: Date | string | null | undefined, language: LanguageValue): string {
  const d = toDate(value);
  if (!d) return "";
  const text = new Intl.DateTimeFormat(LOCALE[language], { timeZone: "Asia/Amman", hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  // Normalise the spacing and the Latin day period so both languages read the same way.
  return text.replace(/ | /g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

export type EventCardText = { title: string; titleAr: string; startsAt: Date | string | null; location: string; locationAr: string; details?: string; detailsAr?: string };

/** The event wording of one language, Arabic falling back to English, with the date and time split. */
export function cardEventText(event: EventCardText, language: LanguageValue) {
  const ar = language === "AR";
  const pick = (en: string, arText: string | undefined) => (ar && (arText ?? "").trim() ? (arText as string) : en).trim();
  return {
    title: pick(event.title, event.titleAr),
    date: cardDate(event.startsAt, language),
    time: cardTime(event.startsAt, language),
    location: pick(event.location, event.locationAr),
    details: pick(event.details ?? "", event.detailsAr),
  };
}

/** Arabic, Persian or Urdu letters anywhere in the text. */
export function hasArabic(text: string): boolean {
  return /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/.test(text);
}

/**
 * Greedy word wrap. `measure` returns the width of a string at the size the
 * caller already set. Words longer than the width stay on their own line (the
 * caller shrinks the size when a line still overflows). At most `maxLines`
 * lines; when the text does not fit, the last line ends with an ellipsis.
 */
export function wrapText(text: string, measure: (s: string) => number, maxWidth: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || measure(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  const ellipsis = "…";
  while (last.length > 1 && measure(`${last}${ellipsis}`) > maxWidth) last = last.slice(0, -1).trimEnd();
  kept[maxLines - 1] = `${last}${ellipsis}`;
  return kept;
}

/**
 * In Arabic text a phone number written with spaces ("079 123 4567") would be
 * displayed with its groups in right-to-left order. Wrapping each number run in
 * a left-to-right isolate keeps it readable the way it was typed.
 */
export function isolateNumbers(text: string, rtl: boolean): string {
  if (!rtl) return text;
  return text.replace(/\+?\d[\d\s().\/-]*\d/g, (m) => (/\s/.test(m) ? `\u2066${m}\u2069` : m));
}

/** Removes control characters and collapses whitespace; caps the length. */
export function cleanCardText(text: string, max: number): string {
  return text.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
