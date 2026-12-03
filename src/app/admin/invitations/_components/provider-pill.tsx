"use client";

import { pcAgentText, type ProviderStatusRow } from "./shared";

const LABEL: Record<string, string> = { manual: "Manual (click-to-chat)", meta: "Meta Cloud API", personal: "Personal number (bridge)", openwa: "OpenWA", pc: "PC sender" };

export function pillClass(status: Pick<ProviderStatusRow, "state" | "error" | "configured"> | null) {
  if (!status) return "bg-gray-100 text-gray-700";
  if (status.state === "ready" || status.state === "manual") return "bg-green-100 text-green-800";
  if (status.state === "error" || status.state === "auth_failure" || status.state === "disconnected") return "bg-red-100 text-red-800";
  if (!status.configured || status.state === "missing-config") return "bg-gray-100 text-gray-700";
  return "bg-amber-100 text-amber-800";
}

export function ProviderPill({ status }: { status: ProviderStatusRow | null }) {
  if (!status) return <span className="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600">Provider not checked</span>;
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${pillClass(status)}`} title={status.error || undefined}>
      {LABEL[status.provider] ?? status.provider}: {status.state}
    </span>
  );
}

/** The prominent header pill: "WhatsApp: Not connected" or "Connected as +962...". */
export function WhatsAppPill({ status }: { status: ProviderStatusRow | null }) {
  if (!status) return <span className="px-3 py-1.5 rounded-full text-sm bg-gray-100 text-gray-600">WhatsApp: checking...</span>;
  const connected = status.state === "ready";
  const manual = status.provider === "manual";
  if (status.provider === "pc") {
    const online = status.agent?.online === true;
    return (
      <span className={`px-3 py-1.5 rounded-full text-sm font-medium ${connected ? "bg-green-100 text-green-800" : online ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`} title={status.error || undefined}>
        <span className={`inline-block w-2 h-2 rounded-full mr-2 align-middle ${connected ? "bg-green-600" : "bg-gray-400"}`} />
        WhatsApp: {connected ? `PC sender online${status.accountPhone ? ` as +${status.accountPhone.replace(/^\+/, "")}` : ""}` : pcAgentText(status.agent, status.pcKeySet !== false)}
      </span>
    );
  }
  const text = connected
    ? `WhatsApp: Connected${status.accountPhone ? ` as +${status.accountPhone.replace(/^\+/, "")}` : ` (${LABEL[status.provider] ?? status.provider})`}`
    : manual
      ? "WhatsApp: Not connected (manual, opens WhatsApp for each guest)"
      : `WhatsApp: Not connected (${LABEL[status.provider] ?? status.provider}: ${status.state})`;
  return (
    <span className={`px-3 py-1.5 rounded-full text-sm font-medium ${connected ? "bg-green-100 text-green-800" : manual ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`} title={status.error || undefined}>
      <span className={`inline-block w-2 h-2 rounded-full mr-2 align-middle ${connected ? "bg-green-600" : "bg-gray-400"}`} />
      {text}
    </span>
  );
}
