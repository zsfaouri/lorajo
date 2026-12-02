import { ApiError, withAdmin, type ApiContext } from "@/lib/api-helpers";
import {
  CHANNELS,
  INVITE_STATUSES,
  LANGUAGES,
  type ChannelValue,
  type InviteStatusValue,
  type LanguageValue,
} from "@/lib/invite-types";

/**
 * Admin wrapper for the invitations API. Authentication, revocation checks
 * and the session cookie are enforced by withAdmin. This adds:
 *  - generic 500s: internal error text never reaches the client
 *  - mapping of common Prisma errors to 404 / 409
 * Errors are logged with name and code only (never request bodies, which can
 * contain guest data, and never tokens).
 */
export function inviteAdmin<T>(handler: (ctx: ApiContext) => Promise<T>) {
  return withAdmin(async (ctx) => {
    try {
      return await handler(ctx);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : "";
      console.error("Invitations API error:", err instanceof Error ? err.name : "unknown", code);
      if (code === "P2025") throw new ApiError(404, "Not found");
      if (code === "P2002") throw new ApiError(409, "That value already exists");
      throw new ApiError(500, "Internal error");
    }
  });
}

/* ---------- request parsing and validation ---------- */

const MAX_BODY_BYTES = 1_000_000;

export async function readJsonObject(request: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new ApiError(413, "Request is too large");
  const text = await request.text();
  if (text.length > maxBytes) throw new ApiError(413, "Request is too large");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "Invalid JSON body");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ApiError(400, "Body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

export function idParam(value: string): string {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(value)) throw new ApiError(404, "Not found");
  return value;
}

export function str(
  body: Record<string, unknown>,
  key: string,
  opts: { max: number; required?: boolean; label?: string },
): string | undefined {
  const label = opts.label ?? key;
  const v = body[key];
  if (v === undefined || v === null) {
    if (opts.required) throw new ApiError(400, `${label} is required`);
    return undefined;
  }
  if (typeof v !== "string") throw new ApiError(400, `${label} must be text`);
  const t = v.trim();
  if (opts.required && !t) throw new ApiError(400, `${label} is required`);
  if (t.length > opts.max) throw new ApiError(400, `${label} must be at most ${opts.max} characters`);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(t)) throw new ApiError(400, `${label} contains invalid characters`);
  return t;
}

function oneOf<T extends string>(values: readonly T[], v: unknown, label: string): T {
  if (typeof v !== "string" || !(values as readonly string[]).includes(v)) {
    throw new ApiError(400, `${label} is invalid`);
  }
  return v as T;
}

export const parseLanguage = (v: unknown): LanguageValue => oneOf(LANGUAGES, v, "Language");
export const parseStatus = (v: unknown): InviteStatusValue => oneOf(INVITE_STATUSES, v, "Status");
export const parseChannel = (v: unknown): ChannelValue => oneOf(CHANNELS, v, "Channel");

export function parseDateInput(v: unknown, label: string): Date | null {
  if (v === null || v === "") return null;
  if (typeof v !== "string") throw new ApiError(400, `${label} is invalid`);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new ApiError(400, `${label} is invalid`);
  const year = d.getUTCFullYear();
  if (year < 2000 || year > 2100) throw new ApiError(400, `${label} is out of range`);
  return d;
}

export function parseIntRange(v: unknown, min: number, max: number, label: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new ApiError(400, `${label} must be a whole number from ${min} to ${max}`);
  }
  return v;
}

export function parseIdList(v: unknown, label: string, max = 2000): string[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > max) {
    throw new ApiError(400, `${label} must be a list of 1 to ${max} items`);
  }
  const ids = v.map((x) => {
    if (typeof x !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(x)) throw new ApiError(400, `${label} contains an invalid id`);
    return x;
  });
  return Array.from(new Set(ids));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function parseEmail(v: string | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === "") return null;
  const e = v.toLowerCase();
  if (e.length > 160 || !EMAIL_RE.test(e)) throw new ApiError(400, "Email is invalid");
  return e;
}
