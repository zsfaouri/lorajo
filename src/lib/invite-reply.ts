import { createHmac, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@prisma/client";

import { logAudit } from "@/lib/api-helpers";
import { normalizePhone, toAsciiDigits } from "@/lib/invite-phone";

/* ------------------------------------------------------------------ */
/* Reply parsing: YES / NO in English and Arabic                       */
/* ------------------------------------------------------------------ */

const YES_PHRASES = [
  "1", "y", "yes", "yep", "yeah", "attend", "attending", "confirm", "confirmed", "i will attend", "will attend", "rsvp yes",
  "نعم", "ايوه", "ايوا", "اي", "حاضر", "حاضره", "بحضر", "ساحضر", "راح احضر", "اكيد", "موافق", "تاكيد", "اؤكد حضوري", "سأحضر",
];

const NO_PHRASES = [
  "2", "n", "no", "nope", "not attending", "not attend", "cannot attend", "cant attend", "can't attend", "will not attend", "wont attend",
  "decline", "declined", "apologies", "apologize", "sorry", "rsvp no",
  "لا", "كلا", "معتذر", "معتذره", "اعتذر", "اعتذار", "اعتذر عن الحضور", "لن احضر", "مش حاضر", "غير حاضر", "غير حاضره", "ما بقدر", "ما راح احضر", "لا استطيع الحضور",
];

export function normalizeReplyText(value: string): string {
  return toAsciiDigits(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "") // harakat, tatweel
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NORMALIZED_YES = YES_PHRASES.map(normalizeReplyText);
const NORMALIZED_NO = NO_PHRASES.map(normalizeReplyText);

function matchesAny(text: string, phrases: string[]): boolean {
  return phrases.some((phrase) => {
    if (text === phrase) return true;
    if (phrase.length <= 2) return false; // short tokens must match the whole message
    return (` ${text} `).includes(` ${phrase} `);
  });
}

/** Returns "YES", "NO" or "" when the text is not an RSVP answer. NO is checked first ("not attending" contains "attending"). */
export function parseReply(value: string): "YES" | "NO" | "" {
  if (typeof value !== "string" || value.length > 500) return "";
  const text = normalizeReplyText(value);
  if (!text) return "";
  if (matchesAny(text, NORMALIZED_NO)) return "NO";
  if (matchesAny(text, NORMALIZED_YES)) return "YES";
  return "";
}

/* ------------------------------------------------------------------ */
/* Meta webhook helpers                                                */
/* ------------------------------------------------------------------ */

export type InboundMessage = { from: string; text: string };

type MetaMessage = {
  from?: unknown;
  type?: unknown;
  text?: { body?: unknown };
  button?: { text?: unknown; payload?: unknown };
  interactive?: { button_reply?: { id?: unknown; title?: unknown } };
};

const MAX_INBOUND_PER_REQUEST = 50;

/** Pulls sender and text out of a Meta webhook payload (text, template button and interactive button replies). */
export function extractMetaMessages(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: unknown })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = (change as { value?: { messages?: unknown } })?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const raw of messages as MetaMessage[]) {
        const from = typeof raw?.from === "string" ? raw.from : "";
        const pick = [raw?.text?.body, raw?.button?.payload, raw?.button?.text, raw?.interactive?.button_reply?.id, raw?.interactive?.button_reply?.title].find(
          (v): v is string => typeof v === "string" && v.trim() !== "",
        );
        if (from && pick) out.push({ from, text: pick });
        if (out.length >= MAX_INBOUND_PER_REQUEST) return out;
      }
    }
  }
  return out;
}

/** Validates X-Hub-Signature-256 ("sha256=<hex>") over the raw request body. */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Meta sends an integer challenge. Anything else is not echoed back. */
export function isSafeChallenge(value: string | null): value is string {
  return value !== null && /^\d{1,20}$/.test(value);
}

/* ------------------------------------------------------------------ */
/* Applying a reply                                                    */
/* ------------------------------------------------------------------ */

export type InboundOutcome = "updated" | "no_intent" | "invalid_phone" | "no_match" | "ambiguous";

/**
 * Maps a sender phone to ONE invitee and records the answer. Rules:
 *  - exact match on the normalised phone only (no suffix matching),
 *  - only guests of OPEN events,
 *  - if the number is invited to more than one open event the answer is not
 *    applied (it is recorded in the audit log without the number),
 *  - nothing is ever sent back to the sender.
 */
export async function applyInboundReply(
  prisma: PrismaClient,
  input: { phone: string; text: string; source: "meta" | "bridge" | "openwa" | "pc" },
): Promise<{ outcome: InboundOutcome; answer: "YES" | "NO" | "" }> {
  const answer = parseReply(input.text);
  if (!answer) return { outcome: "no_intent", answer };
  const phone = normalizePhone(input.phone);
  if (!phone) return { outcome: "invalid_phone", answer };

  const matches = await prisma.invitee.findMany({
    where: { phone, event: { status: "OPEN" } },
    select: { id: true, eventId: true },
    take: 10,
  });
  if (matches.length === 0) return { outcome: "no_match", answer };

  if (new Set(matches.map((m) => m.eventId)).size > 1) {
    await logAudit(prisma, {
      action: "WHATSAPP_RSVP_AMBIGUOUS",
      entity: "Invitee",
      metadata: { source: input.source, openEvents: new Set(matches.map((m) => m.eventId)).size, phoneEnding: phone.slice(-3) },
    });
    return { outcome: "ambiguous", answer };
  }

  const target = matches[0];
  await prisma.invitee.update({ where: { id: target.id }, data: { rsvp: answer, respondedAt: new Date() } });
  await logAudit(prisma, { action: "WHATSAPP_RSVP", entity: "Invitee", entityId: target.id, metadata: { source: input.source, answer } });
  return { outcome: "updated", answer };
}
