"use client";

import { useRef, useState } from "react";
import Link from "next/link";

import { ProviderPill } from "./provider-pill";
import { api, dangerBtn, inputClass, primaryBtn, secondaryBtn, type InviteeRow, type ProviderStatusRow } from "./shared";

const PHRASE = "SEND SELECTED";

type SendSummary = { sent: number; failed: number; skipped: number; remaining: number; remainingIds: string[] };

/**
 * Prepare, send (real WhatsApp messages through the provider) and retry.
 * The server enforces the typed phrase, the throttle, the batch size and the
 * one-send-per-event lock. This component only loops over batches.
 */
export function SendPanel({
  eventId,
  eventOpen,
  selected,
  invitees,
  failedCount,
  onChange,
  notify,
  onDone,
  cardOn = false,
}: {
  eventId: string;
  eventOpen: boolean;
  selected: string[];
  invitees: InviteeRow[];
  failedCount: number;
  /** Some template has the personalised card switched on. */
  cardOn?: boolean;
  onChange: () => void;
  notify: (m: string) => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<ProviderStatusRow | null>(null);
  const [mode, setMode] = useState<"send" | "retry" | null>(null);
  const [phrase, setPhrase] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const cancel = useRef(false);

  async function check() {
    try {
      setStatus(await api<ProviderStatusRow>("/api/admin/invitations/status"));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not check the provider");
    }
  }

  async function open(next: "send" | "retry") {
    setMode(next);
    setPhrase("");
    setResult(null);
    if (!status) await check();
  }

  async function prepare() {
    try {
      const r = await api<{ total: number; created: number; refreshed: number; skippedSent: number; noPhone: number }>("/api/admin/invitations/prepare", {
        method: "POST",
        body: JSON.stringify({ eventId, ...(selected.length ? { inviteeIds: selected } : {}) }),
      });
      notify(`Prepared: ${r.created} new, ${r.refreshed} refreshed, ${r.skippedSent} already sent, ${r.noPhone} without phone`);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Prepare failed");
    }
  }

  async function runSend() {
    if (!status || status.maxBatch < 1) return;
    cancel.current = false;
    setRunning(true);
    setResult(null);
    const ids = selected.filter((id) => invitees.find((i) => i.id === id)?.phone);
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    setProgress({ done: 0, total: ids.length });
    try {
      outer: for (let i = 0; i < ids.length; i += status.maxBatch) {
        const chunk = ids.slice(i, i + status.maxBatch);
        let body: Record<string, unknown> = { eventId, inviteeIds: chunk, confirm: phrase };
        for (;;) {
          const r = await api<SendSummary>("/api/admin/invitations/send", { method: "POST", body: JSON.stringify(body) });
          sent += r.sent;
          failed += r.failed;
          skipped += r.skipped;
          setProgress({ done: Math.min(ids.length, sent + failed + skipped), total: ids.length });
          if (cancel.current) break outer;
          if (r.remainingIds.length === 0) break;
          body = { eventId, messageIds: r.remainingIds, confirm: phrase };
        }
        if (cancel.current) break;
      }
      setResult(`${cancel.current ? "Stopped. " : ""}Sent ${sent}, failed ${failed}, already sent ${skipped}.`);
      onDone();
    } catch (err) {
      setResult(`Stopped: ${err instanceof Error ? err.message : "send failed"}. Sent ${sent}, failed ${failed} before the stop.`);
    } finally {
      setRunning(false);
      setPhrase("");
      onChange();
    }
  }

  async function runRetry() {
    setRunning(true);
    setResult(null);
    try {
      const r = await api<SendSummary & { remainingFailed: number }>("/api/admin/invitations/retry-failed", { method: "POST", body: JSON.stringify({ eventId, confirm: phrase }) });
      setResult(`Retried: sent ${r.sent}, failed again ${r.failed}.${r.remainingFailed > 0 ? ` ${r.remainingFailed} more failed messages remain: run Retry again.` : ""}`);
    } catch (err) {
      setResult(`Stopped: ${err instanceof Error ? err.message : "retry failed"}`);
    } finally {
      setRunning(false);
      setPhrase("");
      onChange();
    }
  }

  const manual = status?.provider === "manual";
  const count = mode === "retry" ? failedCount : selected.length;
  const seconds = status ? Math.ceil((count * (status.throttleMs + 1000)) / 1000) : 0;
  const canConfirm = phrase === PHRASE && !running && Boolean(status) && !manual && status!.configured && eventOpen && count > 0;

  return (
    <div className="border border-gray-200 rounded p-3 mb-3 text-sm">
      {cardOn && (
        <p className="text-xs text-gray-600 mb-2">
          Personalised cards are on. With the <strong>Manual</strong> provider the card must be attached by hand: use <em>Download card</em> on the guest&apos;s row, open WhatsApp, attach the image and paste the message. With <strong>Meta</strong>, <strong>Personal</strong> or <strong>OpenWA</strong> the card is sent automatically as the image with the message as its caption.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-gray-900">WhatsApp sending</strong>
        <ProviderPill status={status} />
        <button type="button" onClick={check} className="text-blue-600 hover:underline text-xs">Check provider</button>
        <Link href="/admin/invitations/settings" className="text-blue-600 hover:underline text-xs">Provider settings</Link>
        <span className="flex-1" />
        <button type="button" onClick={prepare} className={secondaryBtn} title="Create or refresh the READY message of the selected guests (or all guests when none is selected)">
          Prepare messages{selected.length ? ` (${selected.length})` : " (all)"}
        </button>
        <button type="button" disabled={selected.length === 0 || running} onClick={() => open("send")} className={dangerBtn}>
          Send selected ({selected.length})
        </button>
        <button type="button" disabled={failedCount === 0 || running} onClick={() => open("retry")} className={secondaryBtn}>
          Retry failed ({failedCount})
        </button>
      </div>

      {mode && (
        <div className="mt-3 border border-amber-200 bg-amber-50 rounded p-3">
          {!eventOpen && <p className="text-red-700 mb-2">Set the event to Open first. Guests cannot answer a draft or closed event.</p>}
          {manual && <p className="text-red-700 mb-2">The provider is set to manual, which cannot send automatically. Choose Meta, Personal or OpenWA in the provider settings. For manual sending use Open WhatsApp and Mark as sent.</p>}
          {status && !status.configured && !manual && <p className="text-red-700 mb-2">The provider is not configured: {status.error || "missing settings"}.</p>}
          {status?.error && status.configured && !manual && <p className="text-amber-800 mb-2">Provider note: {status.error}</p>}
          {cardOn && !manual && status && (
            <p className="text-gray-700 mb-2">Personalised cards are on: each guest receives their own card as the image, with the message as the caption.</p>
          )}
          <p className="text-gray-800 mb-2">
            This will send <strong>real WhatsApp messages</strong> to <strong>{count}</strong> guest(s) {mode === "retry" ? "whose message failed" : ""}through <strong>{status?.provider ?? "the provider"}</strong>.
            {status && status.maxBatch > 0 && ` Messages go out ${status.throttleMs >= 1000 ? `one every ${status.throttleMs / 1000} seconds` : "with a short pause"}; about ${seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`}. Keep this page open.`}
            {" "}It cannot be undone. Type <code className="font-mono">{PHRASE}</code> to confirm.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <input className={`${inputClass} w-48`} placeholder={PHRASE} value={phrase} onChange={(e) => setPhrase(e.target.value)} disabled={running} />
            <button type="button" disabled={!canConfirm} onClick={mode === "send" ? runSend : runRetry} className={primaryBtn}>
              {running ? "Sending..." : mode === "send" ? "Confirm and send" : "Confirm and retry"}
            </button>
            {running && mode === "send" && (
              <button type="button" onClick={() => (cancel.current = true)} className={secondaryBtn}>Stop after this batch</button>
            )}
            {!running && <button type="button" onClick={() => { setMode(null); setProgress(null); }} className={secondaryBtn}>Close</button>}
          </div>
          {progress && (
            <div className="mt-3" aria-live="polite">
              <div className="h-2 bg-gray-200 rounded overflow-hidden">
                <div className="h-2 bg-green-600 transition-all" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
              </div>
              <p className="text-xs text-gray-600 mt-1">{progress.done} of {progress.total} processed</p>
            </div>
          )}
          {result && <p className="mt-2 text-gray-900">{result}</p>}
        </div>
      )}
    </div>
  );
}
