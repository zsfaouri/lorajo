/**
 * Plain string unions for the invitations feature. They mirror the Prisma
 * enums but do not import @prisma/client, so the pure helpers (and their unit
 * tests) work without a generated Prisma client.
 */
export const INVITE_STATUSES = ["DRAFT", "OPEN", "CLOSED"] as const;
export type InviteStatusValue = (typeof INVITE_STATUSES)[number];

export const RSVP_VALUES = ["PENDING", "YES", "NO"] as const;
export type RsvpValue = (typeof RSVP_VALUES)[number];

export const CHANNELS = ["WHATSAPP", "EMAIL", "MANUAL"] as const;
export type ChannelValue = (typeof CHANNELS)[number];

export const LANGUAGES = ["EN", "AR"] as const;
export type LanguageValue = (typeof LANGUAGES)[number];

export const MAX_PARTY_SIZE = 10;
export const MAX_NOTE_LENGTH = 300;
