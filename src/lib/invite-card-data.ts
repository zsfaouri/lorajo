import type { PrismaClient } from "@prisma/client";

import { DEFAULT_CARD_CONFIG, parseCardConfig, resolveCardImage, type CardConfig } from "@/lib/invite-card-config";
import type { LanguageValue } from "@/lib/invite-types";

/**
 * Which template provides the personalised card for a guest, and the public
 * card URL. Kept apart from the renderer so routes that only need the URL do
 * not load the native module.
 */
export type CardTemplateRow = { id: string; language: LanguageValue; isActive: boolean; createdAt: Date; cardEnabled: boolean; cardImageUrl: string; cardConfig: string };

export type CardSource = { templateId: string | null; imageSource: string; config: CardConfig };

/** The event's own background choice ('' = follow the template). */
export type CardEventChoice = { cardImage?: string | null } | null | undefined;

/** The active card-enabled template of the language, else the oldest one of the language, else any card-enabled template. */
export function chooseCardTemplate(templates: CardTemplateRow[], language: LanguageValue): CardTemplateRow | null {
  const enabled = templates.filter((t) => t.cardEnabled);
  if (enabled.length === 0) return null;
  const byAge = (a: CardTemplateRow, b: CardTemplateRow) => a.createdAt.getTime() - b.createdAt.getTime();
  const ofLanguage = enabled.filter((t) => t.language === language);
  return ofLanguage.find((t) => t.isActive) ?? [...ofLanguage].sort(byAge)[0] ?? enabled.find((t) => t.isActive) ?? [...enabled].sort(byAge)[0] ?? null;
}

export function cardSourceOf(t: CardTemplateRow | null, event?: CardEventChoice): CardSource {
  return {
    templateId: t?.id ?? null,
    imageSource: resolveCardImage(event?.cardImage, t?.cardImageUrl),
    config: t ? parseCardConfig(t.cardConfig) : { ...DEFAULT_CARD_CONFIG },
  };
}

/**
 * Every guest has a card: the card-enabled template of the language decides
 * the layout options, the event may override the background, and with no
 * card-enabled template at all the street card with the default options is
 * used. Never null, so the invitation page always opens on the design.
 */
export async function cardSourceFor(prisma: PrismaClient, language: LanguageValue, event?: CardEventChoice): Promise<CardSource> {
  const templates = (await prisma.inviteTemplate.findMany({
    where: { cardEnabled: true },
    select: { id: true, language: true, isActive: true, createdAt: true, cardEnabled: true, cardImageUrl: true, cardConfig: true },
    take: 200,
  })) as CardTemplateRow[];
  return cardSourceOf(chooseCardTemplate(templates, language), event);
}

/** Public URL of a guest's personalised card (the token is the credential, as for the RSVP page). */
export function cardUrlFor(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/api/invite-card/${token}`;
}

/** Wording of the optional card link line in the manual click-to-chat text. */
export function cardLinkLine(language: LanguageValue, url: string): string {
  return language === "AR" ? `بطاقة دعوتك الشخصية: ${url}` : `Your personal invitation card: ${url}`;
}
