import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { RsvpForm } from "@/app/rsvp/[token]/rsvp-form";
import { getPrisma } from "@/lib/prisma";
import { cardSourceFor } from "@/lib/invite-card-data";
import { eventValuesFor } from "@/lib/invite-template";
import { isWellFormedToken } from "@/lib/invite-token";
import { rateLimit } from "@/lib/rate-limit";
import { parseResponseParam } from "@/lib/rsvp-auto";

export const dynamic = "force-dynamic";

// Private page: keep it out of search results and do not leak the URL as a referrer.
export const metadata: Metadata = {
  title: "RSVP",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function RsvpPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ response?: string | string[] }>;
}) {
  const { token } = await params;
  // Server-side rule: this page only reads. A GET never changes data, whatever
  // the query string says. The answer in ?response= is passed to the browser,
  // which records it with a POST once the page has loaded (so preview
  // fetchers that do not run JavaScript never answer for the guest).
  const preselect = parseResponseParam((await searchParams).response);

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  if (!rateLimit(`rsvp:page:${ip}`, 60, 10 * 60_000)) notFound();

  // Same generic 404 for malformed, unknown and unpublished: no hint whether a token exists.
  if (!isWellFormedToken(token)) notFound();
  const prisma = getPrisma();
  if (!prisma) notFound();

  const invitee = await prisma.invitee.findUnique({
    where: { token },
    select: {
      name: true,
      language: true,
      token: true,
      rsvp: true,
      partySize: true,
      note: true,
      respondedAt: true,
      event: { select: { title: true, titleAr: true, startsAt: true, location: true, locationAr: true, description: true, descriptionAr: true, status: true } },
    },
  });
  if (!invitee || invitee.event.status === "DRAFT") notFound();

  const ar = invitee.language === "AR";
  const v = eventValuesFor(invitee.event, invitee.language);
  const description = (ar && invitee.event.descriptionAr.trim() ? invitee.event.descriptionAr : invitee.event.description).trim();
  const firstName = invitee.name.trim().split(/\s+/)[0] ?? "";
  // The card is optional: a lookup failure must never break the RSVP page.
  const card = await cardSourceFor(prisma, invitee.language).catch(() => null);
  const cardUrl = card ? `/api/invite-card/${token}` : null;

  return (
    <RsvpForm
      token={token}
      language={invitee.language}
      firstName={firstName}
      eventTitle={v.event}
      eventDate={v.date}
      eventLocation={v.location}
      eventDescription={description}
      closed={invitee.event.status === "CLOSED"}
      preselect={preselect}
      cardUrl={cardUrl}
      initial={{ rsvp: invitee.rsvp, partySize: invitee.partySize, note: invitee.note, respondedAt: invitee.respondedAt?.toISOString() ?? null }}
    />
  );
}
