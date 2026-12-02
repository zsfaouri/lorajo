import { NextRequest } from "next/server";

import { idParam, inviteAdmin } from "@/lib/invite-api";
import { toCsv } from "@/lib/invite-csv";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma }) => {
    const eventId = idParam(id);
    const event = await prisma.inviteEvent.findUniqueOrThrow({ where: { id: eventId }, select: { title: true } });
    const invitees = await prisma.invitee.findMany({ where: { eventId }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 10000 });

    const iso = (d: Date | null) => (d ? d.toISOString() : "");
    const rows: unknown[][] = [
      ["Name", "Phone", "Email", "Language", "RSVP", "Party size", "Note", "Responded at", "Sent at", "Sent via"],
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
      ]),
    ];
    const safeName = event.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "event";
    // BOM so Excel reads Arabic names as UTF-8.
    return new Response("﻿" + toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="rsvp-${safeName}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
