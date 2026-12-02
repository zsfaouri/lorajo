import { ApiError } from "@/lib/api-helpers";
import {
  parseChannel,
  parseEmail,
  parseIntRange,
  parseLanguage,
  str,
} from "@/lib/invite-api";
import { normalizePhone } from "@/lib/invite-phone";
import { MAX_NOTE_LENGTH, MAX_PARTY_SIZE, RSVP_VALUES, type RsvpValue } from "@/lib/invite-types";

/** Explicit field picking for Invitee. Token and ids are never client-settable. */
export function pickInviteeData(body: Record<string, unknown>, mode: "create" | "update") {
  const create = mode === "create";
  const data: {
    name?: string;
    phone?: string | null;
    email?: string | null;
    language?: "EN" | "AR";
    partySize?: number;
    note?: string;
    rsvp?: RsvpValue;
    respondedAt?: Date | null;
    sentAt?: Date | null;
    sentVia?: "WHATSAPP" | "EMAIL" | "MANUAL" | null;
  } = {};

  const name = str(body, "name", { max: 120, required: create, label: "Name" });
  if (name !== undefined) data.name = name.replace(/\s+/g, " ");

  if ("phone" in body) {
    const raw = str(body, "phone", { max: 40, label: "Phone" });
    if (!raw) data.phone = null;
    else {
      const p = normalizePhone(raw);
      if (!p) throw new ApiError(400, "Phone number is not valid");
      data.phone = p;
    }
  }
  if ("email" in body) data.email = parseEmail(str(body, "email", { max: 160, label: "Email" })) ?? null;
  if ("language" in body) data.language = parseLanguage(body.language);
  if ("partySize" in body) data.partySize = parseIntRange(body.partySize, 1, MAX_PARTY_SIZE, "Party size");
  const note = str(body, "note", { max: MAX_NOTE_LENGTH, label: "Note" });
  if (note !== undefined) data.note = note;

  if ("rsvp" in body) {
    if (typeof body.rsvp !== "string" || !(RSVP_VALUES as readonly string[]).includes(body.rsvp)) {
      throw new ApiError(400, "RSVP is invalid");
    }
    data.rsvp = body.rsvp as RsvpValue;
    data.respondedAt = data.rsvp === "PENDING" ? null : new Date();
  }
  if ("sent" in body) {
    if (typeof body.sent !== "boolean") throw new ApiError(400, "Sent must be true or false");
    if (body.sent) {
      data.sentAt = new Date();
      data.sentVia = body.sentVia ? parseChannel(body.sentVia) : "MANUAL";
    } else {
      data.sentAt = null;
      data.sentVia = null;
    }
  }

  if (create && data.phone == null && data.email == null) {
    throw new ApiError(400, "A phone number or an email is required");
  }
  if (!create && Object.keys(data).length === 0) throw new ApiError(400, "Nothing to update");
  return data;
}
