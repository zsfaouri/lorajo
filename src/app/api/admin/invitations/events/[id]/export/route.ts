import { NextRequest } from "next/server";

import { ApiError } from "@/lib/api-helpers";
import { idParam, inviteAdmin } from "@/lib/invite-api";
import { toCsv } from "@/lib/invite-csv";
import { siteUrl } from "@/lib/seo";

type Ctx = { params: Promise<{ id: string }> };

/** CSV of RSVP results. Optional ?rsvp=YES|NO|PENDING filters the rows (attending list, apologies list, no response list). */
export async function GET(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  const filterParam = req.nextUrl.searchParams.get("rsvp");
  return inviteAdmin(async ({ prisma }) => {
    const eventId = idParam(id);
    const filter = filterParam === null || filterParam === "" || filterParam === "ALL" ? null : filterParam;
    if (filter !== null && filter !== "YES" && filter !== "NO" && filter !== "PENDING") throw new ApiError(400, "Filter is invalid");

    const event = await prisma.inviteEvent.findUniqueOrThrow({ where: { id: eventId }, select: { title: true } });
    const invitees = await prisma.invitee.findMany({
      where: { eventId, ...(filter ? { rsvp: filter } : {}) },
      include: { message: { select: { status: true, error: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 10000,
    });

    const base = siteUrl();
    const iso = (d: Date | null) => (d ? d.toISOString() : "");
    const rows: unknown[][] = [
      ["Name", "Phone", "Email", "Language", "RSVP", "Party size", "Note", "Responded at", "Sent at", "Sent via", "Message status", "Message error", "Source tab", "RSVP link"],
      ...invitees.map((i) => [
        i.name,
        i.phone ?? "",
        i.email ?? "",
        i.language,
        i.rsvp,
        i.rsvp === "YES" ? i.partySize : 0,
        i.note,
        iso(i.respondedAt),
        iso(i.sentAt),
        i.sentVia ?? "",
        i.message?.status ?? "",
        i.message?.error ?? "",
        i.sourceTab,
        `${base}/rsvp/${i.token}`,
      ]),
    ];
    const safeName = event.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "event";
    const suffix = filter ? `-${filter.toLowerCase()}` : "";
    // BOM so Excel reads Arabic names as UTF-8.
    return new Response("﻿" + toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="rsvp-${safeName}${suffix}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
