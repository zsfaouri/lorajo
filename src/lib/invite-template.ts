import { cardDate, cardTime } from "@/lib/invite-card-text";
import type { LanguageValue } from "@/lib/invite-types";

export const PLACEHOLDERS = ["name", "event", "date", "time", "location", "link", "rsvp_link", "attending_link", "not_attending_link", "phone"] as const;
export type PlaceholderName = (typeof PLACEHOLDERS)[number];

const PLACEHOLDER_RE = new RegExp(`\\{\\{\\s*(${PLACEHOLDERS.join("|")})\\s*\\}\\}`, "g");

/**
 * Single-pass replacement: values are inserted literally and are never
 * re-scanned, so a guest name containing "{{rsvp_link}}" cannot expand.
 * Unknown placeholders are left untouched.
 */
export function renderTemplate(body: string, values: Record<PlaceholderName, string>): string {
  return body.replace(PLACEHOLDER_RE, (_m, key: PlaceholderName) => values[key]);
}

/**
 * Values for every placeholder of one guest. `base` is the public site URL
 * without a trailing slash. link (alias of rsvp_link) opens the guest's
 * invitation page. attending_link and not_attending_link open the
 * RSVP page with the answer in the query string; the page records it in the
 * browser once loaded (one tap in WhatsApp) and the guest can still change it.
 * rsvp_link opens the page with both buttons and records nothing by itself.
 */
export function templateValuesFor(
  invitee: { name: string; phone: string | null; token: string; language: LanguageValue },
  event: EventTextSource,
  base: string,
): Record<PlaceholderName, string> {
  const v = eventValuesFor(event, invitee.language);
  const link = `${base.replace(/\/+$/, "")}/rsvp/${invitee.token}`;
  return {
    name: invitee.name,
    event: v.event,
    date: v.date,
    time: v.time,
    location: v.location,
    link,
    rsvp_link: link,
    attending_link: `${link}?response=YES`,
    not_attending_link: `${link}?response=NO`,
    phone: invitee.phone ?? "",
  };
}

/** Click-to-chat URL. With no phone it opens WhatsApp's chat picker. */
export function buildWhatsAppUrl(phoneDigits: string | null | undefined, text: string): string {
  const digits = (phoneDigits ?? "").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Jordan has no daylight saving time since 2022, so the offset is fixed. */
export const AMMAN_OFFSET = "+03:00";

/** Date only, in the guest's language and Amman time: "Saturday, 14 March 2026" / "السبت، 14 آذار 2026". The time is {{time}}. */
export function formatEventDate(date: Date | string | null | undefined, language: LanguageValue): string {
  return cardDate(date, language);
}

/** Time only, 12 hour clock in Amman time: "6:00 pm" / "6:00 م". */
export function formatEventTime(date: Date | string | null | undefined, language: LanguageValue): string {
  return cardTime(date, language);
}

/** Value for <input type="datetime-local"> in Amman time. */
export function toAmmanInputValue(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Amman",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Converts a datetime-local value (Amman wall time) to an ISO string. */
export function fromAmmanInputValue(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00${AMMAN_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export type EventTextSource = {
  title: string;
  titleAr: string;
  startsAt: Date | string | null;
  location: string;
  locationAr: string;
  /** Optional extra line (dress code, contact number). Older callers may omit it. */
  details?: string;
  detailsAr?: string;
};

/** Picks the event wording for the guest's language (Arabic falls back to English). */
export function eventValuesFor(event: EventTextSource, language: LanguageValue) {
  const ar = language === "AR";
  const pick = (en: string, arText: string | undefined) => (ar && (arText ?? "").trim() ? (arText as string) : en).trim();
  return {
    event: pick(event.title, event.titleAr),
    date: formatEventDate(event.startsAt, language),
    time: formatEventTime(event.startsAt, language),
    location: pick(event.location, event.locationAr),
    details: pick(event.details ?? "", event.detailsAr),
  };
}

/** Used when the database has no template for a language. */
export const FALLBACK_TEMPLATES: Record<LanguageValue, string> = {
  EN: "Dear {{name}},\n\nYou are invited to {{event}}.\n\nDate: {{date}}\nTime: {{time}}\nLocation: {{location}}\n\nOpen your invitation:\n{{link}}\n\nAttending: {{attending_link}}\nNot attending: {{not_attending_link}}\n\nWith kind regards,\nLuweibdeh Old Residents Association (L.O.R.A)",
  AR: "عزيزي/عزيزتي {{name}}،\n\nيسرنا دعوتكم إلى {{event}}.\n\nالتاريخ: {{date}}\nالوقت: {{time}}\nالمكان: {{location}}\n\nافتحوا دعوتكم:\n{{link}}\n\nسأحضر: {{attending_link}}\nأعتذر عن الحضور: {{not_attending_link}}\n\nمع خالص التقدير،\nجمعية سكان جبل اللويبدة القدامى (لورا)",
};

/** The Part 4 wording of the two seeded defaults; Part 5 of invitations.sql rewrites a default only while its body still equals this. */
export const PART4_TEMPLATES: Record<LanguageValue, string> = {
  EN: "Dear {{name}},\n\nThe Luweibdeh Old Residents Association (L.O.R.A) warmly invites you to {{event}}.\n\nDate: {{date}}\nLocation: {{location}}\n\nTo reply, tap one link:\nAttending: {{attending_link}}\nNot attending: {{not_attending_link}}\n\nWith kind regards,\nL.O.R.A",
  AR: "عزيزي/عزيزتي {{name}}،\n\nيسر جمعية سكان جبل اللويبدة القدامى (لورا) أن تدعوكم لحضور {{event}}.\n\nالتاريخ: {{date}}\nالمكان: {{location}}\n\nللرد اضغط على أحد الرابطين:\nسأحضر: {{attending_link}}\nأعتذر عن الحضور: {{not_attending_link}}\n\nمع خالص التقدير،\nجمعية سكان جبل اللويبدة القدامى (لورا)",
};
