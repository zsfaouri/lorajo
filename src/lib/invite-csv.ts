import { normalizePhone, toAsciiDigits } from "@/lib/invite-phone";
import type { LanguageValue } from "@/lib/invite-types";

/* ------------------------------------------------------------------ */
/* CSV parsing                                                         */
/* ------------------------------------------------------------------ */

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  let best = ",";
  for (const d of [";", "\t"]) if (counts[d] > counts[best]) best = d;
  return best;
}

/** RFC 4180 style parser. Handles quotes, escaped quotes, CRLF, BOM. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/* ------------------------------------------------------------------ */
/* Header mapping (English and Arabic)                                 */
/* ------------------------------------------------------------------ */

export type InviteField = "name" | "phone" | "email" | "language";

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "") // harakat and tatweel
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^a-z0-9؀-ۿ]+/g, "")
    .trim();
}

const HEADER_ALIASES: Record<InviteField, string[]> = {
  name: ["name", "fullname", "guest", "guestname", "contact", "invitee", "الاسم", "اسم", "الاسمالكامل", "اسمالضيف", "الضيف", "المدعو"],
  phone: [
    "phone", "phonenumber", "mobile", "mobilenumber", "whatsapp", "whatsappnumber", "tel", "telephone", "cell", "number", "contactnumber", "رقم",
    "رقمالهاتف", "الهاتف", "هاتف", "الجوال", "رقمالجوال", "جوال", "واتساب", "واتسااب", "رقمالواتساب",
    "موبايل", "الموبايل", "رقمالموبايل",
  ],
  email: ["email", "emailaddress", "mail", "البريد", "البريدالالكتروني", "ايميل", "الايميل", "البريدالاكتروني"],
  language: ["language", "lang", "اللغه", "لغه"],
};

const LOOKUP = new Map<string, InviteField>();
for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [InviteField, string[]][]) {
  for (const a of aliases) LOOKUP.set(normalizeHeader(a), field);
}

/** Maps column index to field. Returns null when no Name column is found. */
export function mapHeaders(header: string[]): Partial<Record<InviteField, number>> | null {
  const map: Partial<Record<InviteField, number>> = {};
  header.forEach((h, idx) => {
    const field = LOOKUP.get(normalizeHeader(h));
    if (field && map[field] === undefined) map[field] = idx;
  });
  return map.name === undefined ? null : map;
}

/* ------------------------------------------------------------------ */
/* Row parsing                                                         */
/* ------------------------------------------------------------------ */

export type ParsedRow = {
  /** Sheet tab the row came from (empty for pasted CSV). */
  sourceTab?: string;
  line: number; // 1-based line number in the source (header is line 1)
  name: string;
  phone: string | null;
  email: string | null;
  language: LanguageValue;
};

export type RowProblem = { line: number; name: string; reason: string };

export type ParseResult = {
  rows: ParsedRow[];
  invalid: RowProblem[];
  skipped: RowProblem[];
  headerError: string | null;
  /** True when the header was not recognised and the name and phone columns were guessed from the data. */
  columnsGuessed: boolean;
};

export const MAX_IMPORT_ROWS = 2000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ARABIC_RE = /[؀-ۿ]/;

function parseLanguageCell(value: string | undefined): LanguageValue | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (["ar", "arabic", "عربي", "عربى", "العربية", "عربية"].includes(v)) return "AR";
  if (["en", "english", "انجليزي", "إنجليزي", "الانجليزية", "الإنجليزية", "انجليزية"].includes(v)) return "EN";
  return null;
}

export type ParseOptions = {
  /** "AUTO" picks Arabic when the name contains Arabic script. */
  defaultLanguage?: LanguageValue | "AUTO";
  /** Phone numbers already invited to this event (normalized). */
  existingPhones?: Set<string>;
  /** Emails already invited to this event (lowercase). */
  existingEmails?: Set<string>;
};

/**
 * Fallback when the header row is not recognised: the column where most cells
 * look like phone numbers is the phone, the first other column with mostly
 * text is the name. Only used when headers fail, and the preview says so.
 */
export function guessColumns(table: string[][]): Partial<Record<InviteField, number>> | null {
  const data = table.slice(1, 61);
  const width = Math.max(0, ...table.slice(0, 61).map((r) => r.length));
  let phoneCol = -1;
  let phoneScore = 0;
  const textScore: number[] = [];
  for (let c = 0; c < width; c++) {
    let phones = 0;
    let texts = 0;
    let filled = 0;
    for (const r of data) {
      const v = (r[c] ?? "").trim();
      if (!v) continue;
      filled++;
      const n = normalizePhone(v);
      if (n && n.length >= 7) phones++;
      else if (!EMAIL_RE.test(v) && v.length > 1) texts++;
    }
    textScore[c] = filled > 0 ? texts / filled : 0;
    if (filled > 0 && phones / filled >= 0.5 && phones > phoneScore) {
      phoneScore = phones;
      phoneCol = c;
    }
  }
  if (phoneCol < 0) return null;
  const nameCol = textScore.findIndex((score, c) => c !== phoneCol && score >= 0.5);
  if (nameCol < 0) return null;
  return { name: nameCol, phone: phoneCol };
}

export function parseInviteeCsv(text: string, options: ParseOptions = {}): ParseResult {
  return parseInviteeTable(parseCsv(text), options);
}

/** Same as parseInviteeCsv but for rows that are already split (for example from the Sheets API). */
export function parseInviteeTable(table: string[][], options: ParseOptions = {}): ParseResult {
  const result: ParseResult = { rows: [], invalid: [], skipped: [], headerError: null, columnsGuessed: false };
  if (table.length === 0) {
    result.headerError = "The file is empty.";
    return result;
  }
  let cols = mapHeaders(table[0]);
  if (!cols || (cols.phone === undefined && cols.email === undefined)) {
    const guess = guessColumns(table);
    if (guess) {
      cols = guess;
      result.columnsGuessed = true;
    }
  }
  if (!cols) {
    result.headerError =
      "No Name column found. The first row must be a header with Name (or الاسم) and Phone or Email.";
    return result;
  }
  if (cols.phone === undefined && cols.email === undefined) {
    result.headerError = "No Phone or Email column found.";
    return result;
  }
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    result.headerError = `Too many rows. The limit is ${MAX_IMPORT_ROWS} per import.`;
    return result;
  }

  const defaultLanguage = options.defaultLanguage ?? "AUTO";
  const seenPhones = new Set<string>();
  const seenEmails = new Set<string>();

  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const line = i + 1;
    const cell = (idx: number | undefined) => (idx === undefined ? "" : (r[idx] ?? "").trim());

    const name = cell(cols.name).replace(/\s+/g, " ");
    const phoneRaw = cell(cols.phone);
    const emailRaw = cell(cols.email).toLowerCase();

    if (!name) {
      result.invalid.push({ line, name: "", reason: "Missing name" });
      continue;
    }
    if (name.length > 120) {
      result.invalid.push({ line, name: name.slice(0, 40), reason: "Name is longer than 120 characters" });
      continue;
    }

    let phone: string | null = null;
    if (phoneRaw) {
      phone = normalizePhone(phoneRaw);
      if (!phone) {
        result.invalid.push({ line, name, reason: `Invalid phone number "${toAsciiDigits(phoneRaw).slice(0, 30)}"` });
        continue;
      }
    }
    let email: string | null = null;
    if (emailRaw) {
      if (emailRaw.length > 160 || !EMAIL_RE.test(emailRaw)) {
        result.invalid.push({ line, name, reason: "Invalid email address" });
        continue;
      }
      email = emailRaw;
    }
    if (!phone && !email) {
      result.invalid.push({ line, name, reason: "Needs a phone number or an email" });
      continue;
    }

    if (phone && (seenPhones.has(phone) || options.existingPhones?.has(phone))) {
      result.skipped.push({
        line,
        name,
        reason: seenPhones.has(phone) ? "Duplicate phone in this file" : "Phone already invited to this event",
      });
      continue;
    }
    if (!phone && email && (seenEmails.has(email) || options.existingEmails?.has(email))) {
      result.skipped.push({
        line,
        name,
        reason: seenEmails.has(email) ? "Duplicate email in this file" : "Email already invited to this event",
      });
      continue;
    }
    if (phone) seenPhones.add(phone);
    if (email) seenEmails.add(email);

    const language =
      parseLanguageCell(cell(cols.language)) ??
      (defaultLanguage === "AUTO" ? (ARABIC_RE.test(name) ? "AR" : "EN") : defaultLanguage);

    result.rows.push({ line, name, phone, email, language });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Google Sheets URL                                                    */
/* ------------------------------------------------------------------ */

/**
 * Converts a Google Sheets share URL to its CSV export URL. Returns null when
 * the URL is not a docs.google.com spreadsheet link (blocks SSRF to anything
 * else).
 */
export function sheetIdFromUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "docs.google.com" || url.username || url.password) return null;
  return url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:\/|$)/)?.[1] ?? null;
}

export function sheetGidFromUrl(input: string): string | null {
  try {
    const url = new URL(input.trim());
    return (url.hash.match(/gid=(\d{1,12})/) ?? url.search.match(/[?&]gid=(\d{1,12})/))?.[1] ?? null;
  } catch {
    return null;
  }
}

export function sheetCsvUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "docs.google.com" || url.username || url.password) return null;
  const m = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:\/|$)/);
  if (!m) return null;
  const gid = (url.hash.match(/gid=(\d{1,12})/) ?? url.search.match(/[?&]gid=(\d{1,12})/))?.[1];
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}`;
}

/* ------------------------------------------------------------------ */
/* CSV output with formula-injection protection                        */
/* ------------------------------------------------------------------ */

/**
 * Escapes one CSV cell. Cells that start with = + - @ (or tab/CR) are prefixed
 * with a single quote so spreadsheet apps never evaluate them as formulas.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
