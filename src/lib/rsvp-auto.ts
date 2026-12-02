export type RsvpAnswer = "YES" | "NO";
export type RsvpState = "PENDING" | RsvpAnswer;

/**
 * Reads ?response= from the WhatsApp links ({{attending_link}} = YES,
 * {{not_attending_link}} = NO). Anything else means "no preselection".
 */
export function parseResponseParam(raw: string | string[] | null | undefined): RsvpAnswer | null {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  return value === "YES" || value === "NO" ? value : null;
}

/**
 * Decides whether the RSVP page should record the answer from the link by
 * itself, in the browser, as soon as it loads.
 *
 * Only when a response is present in the link, the event still accepts
 * answers, and the answer would change something (first answer, or a
 * different answer than the one on file). Opening the same link twice, or
 * the plain {{rsvp_link}}, never writes anything. The server never records on
 * GET: this runs client side, so link preview fetchers (WhatsApp, Telegram,
 * iMessage) that do not run JavaScript cannot answer on the guest's behalf.
 */
export function shouldAutoRecord(input: { response: RsvpAnswer | null; current: RsvpState; closed: boolean }): boolean {
  if (!input.response) return false;
  if (input.closed) return false;
  return input.current === "PENDING" || input.current !== input.response;
}
