/** Pure helpers for the admin Responses lists (attending / not attending / no answer yet). */

export type ResponseList = "YES" | "NO" | "PENDING";

export const LIST_LABEL: Record<ResponseList, string> = { YES: "Attending", NO: "Not attending", PENDING: "No answer yet" };

type Guest = { name: string; rsvp: ResponseList; partySize: number; respondedAt: string | null };

/** Splits guests into the three lists. Answered lists: latest answer first; no answer: by name. */
export function splitResponses<T extends Guest>(invitees: T[]): Record<ResponseList, T[]> {
  const byAnswerTime = (a: T, b: T) => {
    const ta = a.respondedAt ? Date.parse(a.respondedAt) : 0;
    const tb = b.respondedAt ? Date.parse(b.respondedAt) : 0;
    return tb - ta || a.name.localeCompare(b.name);
  };
  return {
    YES: invitees.filter((i) => i.rsvp === "YES").sort(byAnswerTime),
    NO: invitees.filter((i) => i.rsvp === "NO").sort(byAnswerTime),
    PENDING: invitees.filter((i) => i.rsvp === "PENDING").sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Guests in total for the attending list (each attending invitee counts their party, themselves included). */
export function guestsTotal(list: Guest[]): number {
  return list.reduce((sum, i) => sum + (i.rsvp === "YES" ? i.partySize : 0), 0);
}
