"use client";

import type { ProviderStatusRow } from "./shared";

const LABEL: Record<string, string> = { manual: "Manual (click-to-chat)", meta: "Meta Cloud API", personal: "Personal number (bridge)", openwa: "OpenWA" };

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
