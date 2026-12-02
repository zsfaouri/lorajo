import { ApiError } from "@/lib/api-helpers";
import { parseDateInput, parseStatus, str } from "@/lib/invite-api";
import { parseCardImageSource } from "@/lib/invite-templates";

/** Explicit field picking for InviteEvent. Never pass the raw body to Prisma. */
export function pickEventData(body: Record<string, unknown>, mode: "create" | "update") {
  const create = mode === "create";
  const data: {
    title?: string;
    titleAr?: string;
    startsAt?: Date | null;
    location?: string;
    locationAr?: string;
    description?: string;
    descriptionAr?: string;
    details?: string;
    detailsAr?: string;
    cardImage?: string;
    status?: "DRAFT" | "OPEN" | "CLOSED";
  } = {};

  const title = str(body, "title", { max: 160, required: create, label: "Title" });
  if (title !== undefined) data.title = title;
  const titleAr = str(body, "titleAr", { max: 160, label: "Arabic title" });
  if (titleAr !== undefined) data.titleAr = titleAr;
  const location = str(body, "location", { max: 200, label: "Location" });
  if (location !== undefined) data.location = location;
  const locationAr = str(body, "locationAr", { max: 200, label: "Arabic location" });
  if (locationAr !== undefined) data.locationAr = locationAr;
  const description = str(body, "description", { max: 2000, label: "Description" });
  if (description !== undefined) data.description = description;
  const descriptionAr = str(body, "descriptionAr", { max: 2000, label: "Arabic description" });
  if (descriptionAr !== undefined) data.descriptionAr = descriptionAr;
  const details = str(body, "details", { max: 300, label: "Details" });
  if (details !== undefined) data.details = details;
  const detailsAr = str(body, "detailsAr", { max: 300, label: "Arabic details" });
  if (detailsAr !== undefined) data.detailsAr = detailsAr;
  if ("cardImage" in body) data.cardImage = parseCardImageSource(body.cardImage);
  if ("startsAt" in body) data.startsAt = parseDateInput(body.startsAt, "Start date");
  if ("status" in body) data.status = parseStatus(body.status);

  if (!create && Object.keys(data).length === 0) throw new ApiError(400, "Nothing to update");
  return data;
}

export type EventStats = {
  invited: number;
  sent: number;
  yes: number;
  no: number;
  pending: number;
  guestsAttending: number;
};

export const emptyStats = (): EventStats => ({ invited: 0, sent: 0, yes: 0, no: 0, pending: 0, guestsAttending: 0 });

type Group = { eventId: string; rsvp: "PENDING" | "YES" | "NO"; _count: { _all: number }; _sum: { partySize: number | null } };

export function buildStats(groups: Group[], sent: { eventId: string; _count: { _all: number } }[]) {
  const map = new Map<string, EventStats>();
  const get = (id: string) => {
    let s = map.get(id);
    if (!s) map.set(id, (s = emptyStats()));
    return s;
  };
  for (const g of groups) {
    const s = get(g.eventId);
    const n = g._count._all;
    s.invited += n;
    if (g.rsvp === "YES") {
      s.yes += n;
      s.guestsAttending += g._sum.partySize ?? 0;
    } else if (g.rsvp === "NO") s.no += n;
    else s.pending += n;
  }
  for (const x of sent) get(x.eventId).sent = x._count._all;
  return map;
}
