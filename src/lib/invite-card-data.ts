import type { PrismaClient } from "@prisma/client";

import { parseCardConfig, type CardConfig } from "@/lib/invite-card-config";
import type { LanguageValue } from "@/lib/invite-types";

/**
 * Which template provides the personalised card for a guest, and the public
 * card URL. Kept apart from the renderer so routes that only need the URL do
 * not load the native module.
 */
export type CardTemplateRow = { id: string; language: LanguageValue; isActive: boolean; createdAt: Date; cardEnabled: boolean; cardImageUrl: string; cardConfig: string };

export type CardSource = { templateId: string; imageSource: string; config: CardConfig };

/** The active card-enabled template of the language, else the oldest one of the language, else any card-enabled template. */
export function chooseCardTemplate(templates: CardTemplateRow[], language: LanguageValue): CardTemplateRow | null {
  const enabled = templates.filter((t) => t.cardEnabled);
  if (enabled.length === 0) return null;
  const byAge = (a: CardTemplateRow, b: CardTemplateRow) => a.createdAt.getTime() - b.createdAt.getTime();
  const ofLanguage = enabled.filter((t) => t.language === language);
  return ofLanguage.find((t) => t.isActive) ?? [...ofLanguage].sort(byAge)[0] ?? enabled.find((t) => t.isActive) ?? [...enabled].sort(byAge)[0] ?? null;
}

export function cardSourceOf(t: CardTemplateRow): CardSource {
  return { templateId: t.id, imageSource: t.cardImageUrl, config: parseCardConfig(t.cardConfig) };
}

export async function cardSourceFor(prisma: PrismaClient, language: LanguageValue): Promise<CardSource | null> {
  const templates = (await prisma.inviteTemplate.findMany({
    where: { cardEnabled: true },
    select: { id: true, language: true, isActive: true, createdAt: true, cardEnabled: true, cardImageUrl: true, cardConfig: true },
    take: 200,
  })) as CardTemplateRow[];
  const chosen = chooseCardTemplate(templates, language);
  return chosen ? cardSourceOf(chosen) : null;
}

/** Public URL of a guest's personalised card (the token is the credential, as for the RSVP page). */
export function cardUrlFor(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/api/invite-card/${token}`;
}

/** Wording of the optional card link line in the manual click-to-chat text. */
export function cardLinkLine(language: LanguageValue, url: string): string {
  return language === "AR" ? `بطاقة دعوتك الشخصية: ${url}` : `Your personal invitation card: ${url}`;
}
