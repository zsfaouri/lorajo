import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { RsvpForm } from "@/app/rsvp/[token]/rsvp-form";
import { getPrisma } from "@/lib/prisma";
import { eventValuesFor } from "@/lib/invite-template";
import { isWellFormedToken } from "@/lib/invite-token";
import { rateLimit } from "@/lib/rate-limit";
import { parseResponseParam } from "@/lib/rsvp-auto";
import { pickTexts } from "@/lib/site-text";
import { RSVP_TEXT_KEYS } from "@/lib/site-text-keys";
import { getSiteTexts } from "@/lib/site-text-server";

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
      event: {
        select: { title: true, titleAr: true, startsAt: true, location: true, locationAr: true, description: true, descriptionAr: true, details: true, detailsAr: true, cardImage: true, status: true },
      },
    },
  });
  if (!invitee || invitee.event.status === "DRAFT") notFound();

  const v = eventValuesFor(invitee.event, invitee.language);
  // The design is the first thing the guest sees: the card carries the name and
  // every event detail. The image route renders it; if it ever fails the page
  // falls back to the same wording as text (see RsvpForm).
  const cardUrl = `/api/invite-card/${token}`;
  const texts = pickTexts(await getSiteTexts(invitee.language === "AR" ? "ar" : "en"), RSVP_TEXT_KEYS);

  return (
    <RsvpForm
      token={token}
      language={invitee.language}
      guestName={invitee.name.trim()}
      eventTitle={v.event}
      eventDate={v.date}
      eventTime={v.time}
      eventLocation={v.location}
      eventDetails={v.details}
      closed={invitee.event.status === "CLOSED"}
      preselect={preselect}
      cardUrl={cardUrl}
      texts={texts}
      initial={{ rsvp: invitee.rsvp, partySize: invitee.partySize, note: invitee.note, respondedAt: invitee.respondedAt?.toISOString() ?? null }}
    />
  );
}
