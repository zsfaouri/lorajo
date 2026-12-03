import type { Prisma, PrismaClient } from "@prisma/client";

import { ApiError } from "@/lib/api-helpers";
import { DEFAULT_CARD_CONFIG, parseCardConfig, resolveCardImage, type CardConfig } from "@/lib/invite-card-config";
import type { EventCardText } from "@/lib/invite-card-text";
import { loadTemplateMedia, type LoadedMedia, type TemplateMediaRef } from "@/lib/invite-media";
import { safeProviderError } from "@/lib/invite-redact";
import { THROTTLE_MS, type InviteSender, type OutgoingMedia } from "@/lib/invite-sender";
import type { Provider } from "@/lib/invite-settings";
import { FALLBACK_TEMPLATES, renderTemplate, templateValuesFor } from "@/lib/invite-template";
import type { LanguageValue } from "@/lib/invite-types";

export const SEND_CONFIRM_PHRASE = "SEND SELECTED";
export const MAX_BATCH_HARD = 200;
export const MAX_BODY = 4000;
const PER_SEND_ALLOWANCE_MS = 20_000; // worst case time of one provider call
const RATE_AVG_MS = 1_500; // typical provider latency used to size batches

/** Seconds a single request may spend sending. Keep below the route's maxDuration (300). */
export function sendBudgetMs(): number {
  const raw = Number(process.env.INVITE_SEND_BUDGET_SECONDS);
  const seconds = Number.isFinite(raw) && raw > 0 ? Math.min(Math.max(raw, 20), 290) : 270;
  return seconds * 1000;
}

/** Largest number of messages the client may submit in one call for this provider. */
export function maxBatchFor(provider: Provider, budgetMs = sendBudgetMs()): number {
  if (provider === "manual") return 0;
  // The PC sender only queues here (one UPDATE), the PC sends at its own pace.
  if (provider === "pc") return MAX_BATCH_HARD;
  return Math.max(1, Math.min(MAX_BATCH_HARD, Math.floor(budgetMs / (THROTTLE_MS[provider] + RATE_AVG_MS))));
}

/* ----------------------------- prepare ----------------------------- */

type TemplateRow = { id: string; language: LanguageValue; body: string; isActive: boolean; createdAt: Date };

/** Explicit template, else the active one for the language, else the oldest for the language, else null (built-in wording). */
export function chooseTemplate(templates: TemplateRow[], language: LanguageValue, explicitId?: string): TemplateRow | null {
  if (explicitId) return templates.find((t) => t.id === explicitId) ?? null;
  const ofLanguage = templates.filter((t) => t.language === language);
  return ofLanguage.find((t) => t.isActive) ?? [...ofLanguage].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null;
}

export type PrepareSummary = { total: number; created: number; refreshed: number; skippedSent: number; noPhone: number };

export async function prepareMessages(
  prisma: PrismaClient,
  opts: { eventId: string; inviteeIds?: string[]; templateId?: string; baseUrl: string },
): Promise<PrepareSummary> {
  const event = await prisma.inviteEvent.findUnique({ where: { id: opts.eventId } });
  if (!event) throw new ApiError(404, "Not found");
  const templates = (await prisma.inviteTemplate.findMany({ take: 200 })) as TemplateRow[];
  if (opts.templateId && !templates.some((t) => t.id === opts.templateId)) throw new ApiError(404, "Template not found");

  const invitees = await prisma.invitee.findMany({
    where: { eventId: opts.eventId, ...(opts.inviteeIds ? { id: { in: opts.inviteeIds } } : {}) },
    include: { message: { select: { id: true, status: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 5000,
  });

  const summary: PrepareSummary = { total: invitees.length, created: 0, refreshed: 0, skippedSent: 0, noPhone: 0 };
  const toCreate: Prisma.InviteMessageCreateManyInput[] = [];
  const updates: { id: string; data: { body: string; templateId: string | null; recipientName: string; recipientPhone: string } }[] = [];

  for (const inv of invitees) {
    if (!inv.phone) {
      summary.noPhone++;
      continue;
    }
    if (inv.message?.status === "SENT") {
      summary.skippedSent++;
      continue;
    }
    const tpl = chooseTemplate(templates, inv.language, opts.templateId);
    const body = renderTemplate(tpl?.body ?? FALLBACK_TEMPLATES[inv.language], templateValuesFor(inv, event, opts.baseUrl)).slice(0, MAX_BODY);
    if (inv.message) {
      updates.push({ id: inv.message.id, data: { body, templateId: tpl?.id ?? null, recipientName: inv.name, recipientPhone: inv.phone } });
    } else {
      toCreate.push({ eventId: opts.eventId, inviteeId: inv.id, templateId: tpl?.id ?? null, body, recipientName: inv.name, recipientPhone: inv.phone });
    }
  }

  if (toCreate.length) {
    const r = await prisma.inviteMessage.createMany({ data: toCreate, skipDuplicates: true });
    summary.created = r.count;
  }
  for (let i = 0; i < updates.length; i += 25) {
    await Promise.all(updates.slice(i, i + 25).map((u) => prisma.inviteMessage.update({ where: { id: u.id }, data: u.data })));
  }
  summary.refreshed = updates.length;
  return summary;
}

/* ------------------------------- send ------------------------------- */

export type SendSummary = {
  sent: number;
  failed: number;
  /** Already SENT or not in this event: not touched. */
  skipped: number;
  /** Eligible messages not attempted because the time budget ran out. Submit them again. */
  remaining: number;
  /** Message ids of the eligible messages that were not attempted. Submit exactly these next. */
  remainingIds: string[];
  results: { messageId: string; status: "SENT" | "FAILED"; error: string }[];
};

export type SendDeps = {
  sender: InviteSender;
  provider: Provider;
  baseUrl: string;
  /** Secret values to scrub from any error text. */
  secrets: string[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  loadMedia?: (t: TemplateMediaRef) => Promise<LoadedMedia | null>;
  /** Renders the personalised card of one guest (poster + name). Defaults to the real renderer. */
  renderCard?: (args: CardRenderArgs) => Promise<OutgoingMedia>;
  budgetMs?: number;
};

export type CardRenderArgs = { imageSource: string; name: string; language: LanguageValue; config: CardConfig; event: EventCardText };

async function defaultRenderCard(args: CardRenderArgs): Promise<OutgoingMedia> {
  // Loaded on demand so the send module stays free of native code until a card is needed.
  const { renderInviteCard } = await import("@/lib/invite-card");
  const card = await renderInviteCard({ imageSource: args.imageSource, name: args.name, language: args.language, config: args.config, event: args.event, format: "jpeg" });
  return { bytes: card.bytes, mimeType: card.mimeType, name: "invitation.jpg" };
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function sendMessages(prisma: PrismaClient, eventId: string, messageIds: string[], deps: SendDeps): Promise<SendSummary> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const loadMedia = deps.loadMedia ?? loadTemplateMedia;
  const renderCard = deps.renderCard ?? defaultRenderCard;
  const budget = deps.budgetMs ?? sendBudgetMs();
  const { sender } = deps;

  if (deps.provider === "manual" || sender.id === "manual") {
    throw new ApiError(400, "The provider is set to manual. Choose Meta, Personal or OpenWA in the settings to send automatically.");
  }
  if (deps.provider === "pc" || sender.id === "pc") throw new ApiError(400, "With the PC sender, messages are queued and sent from the PC.");
  if (!sender.isConfigured()) throw new ApiError(400, "The WhatsApp provider is not configured");
  const cap = maxBatchFor(deps.provider, budget);
  if (messageIds.length > cap) throw new ApiError(400, `At most ${cap} messages can be sent per request. Send in smaller batches.`);

  const event = await prisma.inviteEvent.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, titleAr: true, startsAt: true, location: true, locationAr: true, details: true, detailsAr: true, cardImage: true, status: true },
  });
  if (!event) throw new ApiError(404, "Not found");
  if (event.status !== "OPEN") throw new ApiError(409, "Set the event to Open before sending. Guests cannot answer a draft or closed event.");

  // One automated send per event at a time (prevents double sends and broken throttling).
  const startedAt = now();
  const lock = await prisma.inviteEvent.updateMany({
    where: { id: eventId, OR: [{ sendLockedUntil: null }, { sendLockedUntil: { lt: new Date(startedAt) } }] },
    data: { sendLockedUntil: new Date(startedAt + budget + 30_000) },
  });
  if (lock.count === 0) throw new ApiError(409, "A send is already running for this event. Wait for it to finish.");

  try {
    const found = await prisma.inviteMessage.findMany({
      where: { id: { in: messageIds }, eventId, status: { in: ["READY", "FAILED"] } },
      include: { invitee: { select: { id: true, name: true, phone: true, token: true, language: true } }, template: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const summary: SendSummary = { sent: 0, failed: 0, skipped: messageIds.length - found.length, remaining: 0, remainingIds: [], results: [] };
    if (found.length === 0) return summary;

    // Load each distinct template image once for the whole batch. Templates with the
    // personalised card on render a fresh image per guest instead (below).
    const mediaByTemplate = new Map<string, OutgoingMedia | null>();
    for (const m of found) {
      const t = m.template;
      if (!t || mediaByTemplate.has(t.id)) continue;
      if (t.cardEnabled || (!t.mediaUrl && !t.mediaDriveId)) {
        mediaByTemplate.set(t.id, null);
        continue;
      }
      try {
        const loaded = await loadMedia(t);
        mediaByTemplate.set(t.id, loaded ? { bytes: loaded.bytes, mimeType: loaded.mimeType, name: loaded.name, url: loaded.url } : null);
      } catch (err) {
        // Meta can still fetch a public image by link; everything else must stop before any message goes out.
        if (deps.provider === "meta" && /^https:\/\//.test(t.mediaUrl)) {
          mediaByTemplate.set(t.id, { mimeType: t.mediaMimeType || "image/jpeg", name: t.mediaName, url: t.mediaUrl });
        } else {
          throw new ApiError(400, `The template image could not be loaded: ${safeProviderError(err, deps.secrets, "unknown error")}`);
        }
      }
    }

    const throttle = sender.throttleMs;
    for (let i = 0; i < found.length; i++) {
      const m = found[i];
      if (i > 0 && now() + throttle + PER_SEND_ALLOWANCE_MS > startedAt + budget) {
        summary.remaining = found.length - i;
        summary.remainingIds = found.slice(i).map((x) => x.id);
        break;
      }
      if (i > 0) await sleep(throttle);

      const template = m.template;
      const body = renderTemplate(template?.body ?? FALLBACK_TEMPLATES[m.invitee.language], templateValuesFor(m.invitee, event, deps.baseUrl)).slice(0, MAX_BODY);
      const phone = m.invitee.phone ?? "";

      // Snapshot of who this message goes to, written before the provider is called.
      await prisma.inviteMessage.update({
        where: { id: m.id },
        data: { body, recipientName: m.invitee.name, recipientPhone: phone, recipientSnapshotAt: new Date(now()), provider: deps.provider, attempts: { increment: 1 } },
      });

      try {
        if (!phone) throw new Error("Guest has no phone number");
        let media: OutgoingMedia | null = template ? (mediaByTemplate.get(template.id) ?? null) : null;
        if (!template || template.cardEnabled) {
          // The guest's own card is the image (also with the built-in wording when no template exists);
          // the event may override the background. A render failure fails this message only.
          try {
            media = await renderCard({
              imageSource: resolveCardImage(event.cardImage, template?.cardImageUrl),
              name: m.invitee.name,
              language: m.invitee.language,
              config: template ? parseCardConfig(template.cardConfig) : { ...DEFAULT_CARD_CONFIG },
              event,
            });
          } catch (err) {
            throw new Error(`The personalised card could not be rendered: ${safeProviderError(err, deps.secrets, "unknown error")}`);
          }
        }
        const result = await sender.send({ phone, message: body, media });
        await prisma.inviteMessage.update({
          where: { id: m.id },
          data: { status: "SENT", error: "", providerMessageId: result.providerMessageId.slice(0, 200), sentAt: new Date(now()) },
        });
        await prisma.invitee.update({ where: { id: m.invitee.id }, data: { sentAt: new Date(now()), sentVia: "WHATSAPP" } });
        summary.sent++;
        summary.results.push({ messageId: m.id, status: "SENT", error: "" });
      } catch (err) {
        const error = safeProviderError(err, deps.secrets);
        await prisma.inviteMessage.update({ where: { id: m.id }, data: { status: "FAILED", error } });
        summary.failed++;
        summary.results.push({ messageId: m.id, status: "FAILED", error });
      }
    }
    return summary;
  } finally {
    await prisma.inviteEvent.updateMany({ where: { id: eventId }, data: { sendLockedUntil: null } }).catch(() => undefined);
  }
}

/** Ids of FAILED messages of an event, oldest first, capped to one batch. */
export async function failedMessageIds(prisma: PrismaClient, eventId: string, limit: number): Promise<{ ids: string[]; total: number }> {
  const [rows, total] = await Promise.all([
    prisma.inviteMessage.findMany({ where: { eventId, status: "FAILED" }, select: { id: true }, orderBy: [{ updatedAt: "asc" }, { id: "asc" }], take: limit }),
    prisma.inviteMessage.count({ where: { eventId, status: "FAILED" } }),
  ]);
  return { ids: rows.map((r) => r.id), total };
}
