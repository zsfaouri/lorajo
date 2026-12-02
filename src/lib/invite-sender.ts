/**
 * Invitation sending is MANUAL by design: the admin opens a WhatsApp
 * click-to-chat link (or copies the message) and then marks the guest as sent.
 * No WhatsApp credentials or API keys exist anywhere in this code base.
 *
 * An official Meta WhatsApp Cloud API sender (or an email sender) can plug in
 * later by implementing InviteSender and registering it in getSender(). Keys
 * would then come from server-side environment variables, never from the repo.
 */
import { buildWhatsAppUrl } from "@/lib/invite-template";
import type { ChannelValue } from "@/lib/invite-types";

export type SendRequest = {
  phone: string | null;
  email: string | null;
  message: string;
};

export type SendResult =
  /** The admin must open the URL themselves, then confirm with "mark sent". */
  | { mode: "manual"; channel: ChannelValue; url: string | null }
  /** A future automated provider reports delivery by itself. */
  | { mode: "automatic"; channel: ChannelValue; providerMessageId: string };

export interface InviteSender {
  readonly id: string;
  prepare(request: SendRequest): Promise<SendResult>;
}

export const manualSender: InviteSender = {
  id: "manual",
  async prepare({ phone, message }) {
    return { mode: "manual", channel: "WHATSAPP", url: buildWhatsAppUrl(phone, message) };
  },
};

export function getSender(): InviteSender {
  return manualSender;
}
