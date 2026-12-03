"use client";

import { useEffect } from "react";

export type Language = "EN" | "AR";
export type Rsvp = "PENDING" | "YES" | "NO";
export type Channel = "WHATSAPP" | "EMAIL" | "MANUAL";
export type EventStatus = "DRAFT" | "OPEN" | "CLOSED";

export type EventStats = { invited: number; sent: number; yes: number; no: number; pending: number; guestsAttending: number };

export type InviteEventRow = {
  id: string;
  title: string;
  titleAr: string;
  startsAt: string | null;
  location: string;
  locationAr: string;
  description: string;
  descriptionAr: string;
  details: string;
  detailsAr: string;
  /** '' = follow the template; builtin:street, builtin:imshi or an image URL / Drive id. */
  cardImage: string;
  status: EventStatus;
  stats: EventStats;
};

export type InviteeRow = {
  id: string;
  eventId: string;
  name: string;
  phone: string | null;
  email: string | null;
  language: Language;
  token: string;
  rsvp: Rsvp;
  partySize: number;
  note: string;
  respondedAt: string | null;
  sentAt: string | null;
  sentVia: Channel | null;
  sourceTab: string;
  message: MessageRow | null;
};

/** QUEUED and SENDING only exist with the PC sender: waiting for the PC, and picked up by the PC. */
export type MessageStatus = "READY" | "SENT" | "FAILED" | "QUEUED" | "SENDING";
export type MessageRow = { id: string; status: MessageStatus; provider: string; error: string; attempts: number; sentAt: string | null; recipientSnapshotAt: string | null; queuedAt?: string | null };

export type TemplateRow = {
  id: string;
  name: string;
  language: Language;
  body: string;
  isActive: boolean;
  mediaUrl: string;
  mediaDriveId: string;
  mediaName: string;
  mediaMimeType: string;
  cardEnabled: boolean;
  cardImageUrl: string;
  /** JSON of the card layout, '' = defaults. */
  cardConfig: string;
};

export type Provider = "manual" | "meta" | "personal" | "openwa" | "pc";

/** Live state of the PC sender, from its heartbeats. online = seen in the last 30 seconds. */
export type PcAgent = { online: boolean; state: string; phone: string; name: string; version: string; seenAt: string | null };

/** One sentence for the status of the PC sender. */
export function pcAgentText(agent: PcAgent | null | undefined, keySet: boolean): string {
  if (!keySet) return "No PC key yet: press Create PC key";
  if (!agent || !agent.online) return "PC sender offline: start it on the PC";
  if (agent.state === "ready") return `PC sender online${agent.phone ? `, connected as +${agent.phone}` : ""}`;
  if (agent.state === "qr") return "PC sender online: scan the QR code shown on the PC";
  if (agent.state === "disconnected") return "PC sender online, WhatsApp disconnected: look at the page on the PC";
  return "PC sender online: starting WhatsApp";
}

export type ProviderStatusRow = {
  provider: Provider;
  configured: boolean;
  state: string;
  qrDataUrl: string;
  accountPhone: string;
  displayName: string;
  error: string;
  mode: "cloud" | "bridge" | "manual" | "pc";
  throttleMs: number;
  maxBatch: number;
  webhooks: { meta: string; inbound: string };
  pcKeySet?: boolean;
  agent?: PcAgent;
};

export function messageChip(status: MessageStatus | "NONE") {
  switch (status) {
    case "SENT":
      return "bg-green-100 text-green-800";
    case "FAILED":
      return "bg-red-100 text-red-800";
    case "READY":
      return "bg-blue-100 text-blue-800";
    case "QUEUED":
      return "bg-amber-100 text-amber-800";
    case "SENDING":
      return "bg-purple-100 text-purple-800";
    default:
      return "bg-gray-100 text-gray-600";
  }
}

export const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500";
export const primaryBtn =
  "px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50";
export const secondaryBtn =
  "px-4 py-2 rounded text-sm font-medium bg-gray-200 text-gray-700 hover:bg-gray-300 disabled:opacity-50";
export const dangerBtn =
  "px-4 py-2 rounded text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50";
export const smallBtn =
  "px-2.5 py-1 rounded text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50";

export function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [message, onClose]);
  return (
    <div className="fixed bottom-4 right-4 z-50 bg-gray-900 text-white px-4 py-2 rounded-md shadow-lg text-sm max-w-sm">
      {message}
    </div>
  );
}

/** JSON fetch helper. Throws an Error whose message is safe to show (server messages are generic). */
export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...(init.headers ?? {}) } : init?.headers,
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON response
  }
  if (!res.ok) {
    const msg = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : "Request failed";
    throw new Error(msg);
  }
  return data as T;
}

export function statusBadge(status: string) {
  switch (status) {
    case "OPEN":
    case "YES":
      return "bg-green-100 text-green-800";
    case "CLOSED":
    case "NO":
      return "bg-red-100 text-red-800";
    case "DRAFT":
    case "PENDING":
    default:
      return "bg-gray-100 text-gray-800";
  }
}

export function formatDateTime(iso: string | null) {
  if (!iso) return "No date";
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
