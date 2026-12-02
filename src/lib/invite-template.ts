import type { LanguageValue } from "@/lib/invite-types";

export const PLACEHOLDERS = ["name", "event", "date", "location", "rsvp_link", "attending_link", "not_attending_link", "phone"] as const;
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
 * without a trailing slash. attending_link and not_attending_link open the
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
    location: v.location,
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

export function formatEventDate(date: Date | string | null | undefined, language: LanguageValue): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(language === "AR" ? "ar-JO-u-nu-latn" : "en-GB", {
    timeZone: "Asia/Amman",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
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
};

/** Picks the event wording for the guest's language (Arabic falls back to English). */
export function eventValuesFor(event: EventTextSource, language: LanguageValue) {
  const ar = language === "AR";
  return {
    event: (ar && event.titleAr.trim() ? event.titleAr : event.title).trim(),
    date: formatEventDate(event.startsAt, language),
    location: (ar && event.locationAr.trim() ? event.locationAr : event.location).trim(),
  };
}

/** Used when the database has no template for a language. */
export const FALLBACK_TEMPLATES: Record<LanguageValue, string> = {
  EN: "Dear {{name}},\n\nThe Luweibdeh Old Residents Association (L.O.R.A) warmly invites you to {{event}}.\n\nDate: {{date}}\nLocation: {{location}}\n\nTo reply, tap one link:\nAttending: {{attending_link}}\nNot attending: {{not_attending_link}}\n\nWith kind regards,\nL.O.R.A",
  AR: "عزيزي/عزيزتي {{name}}،\n\nيسر جمعية سكان جبل اللويبدة القدامى (لورا) أن تدعوكم لحضور {{event}}.\n\nالتاريخ: {{date}}\nالمكان: {{location}}\n\nللرد اضغط على أحد الرابطين:\nسأحضر: {{attending_link}}\nأعتذر عن الحضور: {{not_attending_link}}\n\nمع خالص التقدير،\nجمعية سكان جبل اللويبدة القدامى (لورا)",
};
