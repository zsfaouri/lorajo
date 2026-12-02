import { error, ok, requirePrisma } from "@/lib/api-utils";
import { isWellFormedToken } from "@/lib/invite-token";
import { MAX_NOTE_LENGTH, MAX_PARTY_SIZE } from "@/lib/invite-types";
import { rateLimit, requestIp } from "@/lib/rate-limit";

/**
 * Public RSVP endpoint. The unguessable per-guest token is the credential.
 * Rate limited per IP and per token, accepts only a tiny JSON body, answers
 * unknown tokens with a generic 404, and never returns guest details.
 *
 * POST only, on purpose: there is no GET handler, so opening a link (or a
 * messenger fetching a preview of it) can never change an answer.
 */
export async function POST(request: Request) {
  const ip = requestIp(request);
  if (!rateLimit(`rsvp:ip:${ip}`, 30, 10 * 60_000)) return error("Too many attempts. Please try again shortly.", 429);

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return error("Invalid request", 415);
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > 4096) return error("Invalid request", 413);

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4096) return error("Invalid request", 413);
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return error("Invalid request", 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return error("Invalid request", 400);
  }

  const token = body.token;
  if (!isWellFormedToken(token)) return error("Not found", 404);

  const answer = body.rsvp;
  if (answer !== "YES" && answer !== "NO") return error("Invalid request", 400);

  let partySize = 1;
  if (answer === "YES") {
    const n = body.partySize;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_PARTY_SIZE) return error("Invalid request", 400);
    partySize = n;
  }

  let note = "";
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") return error("Invalid request", 400);
    // Plain text only: strip control characters and angle brackets, then cap the length.
    note = body.note.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F<>]/g, "").trim();
    if (note.length > MAX_NOTE_LENGTH) return error("Your note is too long.", 400);
  }

  const prisma = requirePrisma();
  if (!prisma) return error("Service unavailable", 503);

  try {
    // Exact match on the unique token index.
    const invitee = await prisma.invitee.findUnique({
      where: { token },
      select: { id: true, event: { select: { status: true } } },
    });
    if (!invitee || invitee.event.status === "DRAFT") return error("Not found", 404);
    // Per-token limit is applied only to real tokens, so random guesses cannot grow the limiter's memory.
    if (!rateLimit(`rsvp:tok:${token}`, 10, 10 * 60_000)) return error("Too many attempts. Please try again shortly.", 429);
    if (invitee.event.status !== "OPEN") return error("Responses for this event are closed.", 403);

    const respondedAt = new Date();
    await prisma.invitee.update({
      where: { id: invitee.id },
      data: { rsvp: answer, partySize, note, respondedAt },
    });
    // The time is echoed so the page can show "recorded at" without a reload.
    return ok({ ok: true, rsvp: answer, partySize, respondedAt: respondedAt.toISOString() });
  } catch (err) {
    console.error("RSVP respond error:", err instanceof Error ? err.name : "unknown");
    return error("Something went wrong. Please try again.", 500);
  }
}
