"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { ProviderPill } from "./provider-pill";
import { api, dangerBtn, inputClass, primaryBtn, secondaryBtn, smallBtn, type InviteeRow, type ProviderStatusRow } from "./shared";

const PHRASE = "SEND SELECTED";

type SendSummary = { sent: number; failed: number; skipped: number; remaining: number; remainingIds: string[]; queued?: number };
type RenderResult = { message: string; waUrl: string | null; hasPhone: boolean };

/**
 * The send bar under the guest list: "Send to N selected via WhatsApp".
 *  1. prepares the messages of the selection from the active template,
 *  2. asks for the SEND SELECTED confirmation,
 *  3. sends through the configured provider with each guest's card as the
 *     image and the text as the caption (progress bar, per-row status in the
 *     table), or, with the manual provider, walks a queue one guest at a time:
 *     download the card, open WhatsApp with the text, "Mark as sent and next".
 * The server enforces the phrase, the throttle, the batch size and the
 * one-send-per-event lock.
 *
 * With the PC sender (provider "pc") the same button and the same confirmation
 * only QUEUE the messages: the app on the PC picks them up and sends them. The
 * rows then show QUEUED, SENDING, SENT or FAILED and a progress line follows
 * the live refresh of the page.
 */
export function SendBar({
  eventId,
  eventOpen,
  selected,
  invitees,
  failedCount,
  status,
  onCheckStatus,
  onChange,
  notify,
  onDone,
}: {
  eventId: string;
  eventOpen: boolean;
  selected: string[];
  invitees: InviteeRow[];
  failedCount: number;
  status: ProviderStatusRow | null;
  onCheckStatus: () => Promise<void>;
  onChange: () => void;
  notify: (m: string) => void;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"send" | "retry" | "manual" | null>(null);
  const [phrase, setPhrase] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const cancel = useRef(false);
  // Manual queue state.
  const [queue, setQueue] = useState<InviteeRow[]>([]);
  const [qi, setQi] = useState(0);
  const [qText, setQText] = useState<RenderResult | null>(null);
  const [qBusy, setQBusy] = useState(false);

  const manual = status?.provider === "manual";
  const pc = status?.provider === "pc";
  // PC sender progress, from the rows the page refreshes: everything that was put in the queue and not cancelled.
  const pcBatch = invitees.filter((i) => i.message?.queuedAt);
  const pcSent = pcBatch.filter((i) => i.message?.status === "SENT").length;
  const pcFailed = pcBatch.filter((i) => i.message?.status === "FAILED").length;
  const pcQueued = invitees.filter((i) => i.message?.status === "QUEUED").length;
  const pcSending = invitees.filter((i) => i.message?.status === "SENDING").length;
  const pcOnline = status?.agent?.online === true;
  const withPhone = selected.filter((id) => invitees.find((i) => i.id === id)?.phone);

  async function open(next: "send" | "retry") {
    setPhrase("");
    setResult(null);
    setProgress(null);
    if (!status) await onCheckStatus();
    setMode(next);
  }

  async function prepare(ids: string[]) {
    const r = await api<{ total: number; created: number; refreshed: number; skippedSent: number; noPhone: number }>("/api/admin/invitations/prepare", {
      method: "POST",
      body: JSON.stringify({ eventId, inviteeIds: ids }),
    });
    return r;
  }

  async function runSend() {
    if (!status || status.maxBatch < 1) return;
    cancel.current = false;
    setRunning(true);
    setResult(null);
    const ids = withPhone;
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    setProgress(pc ? null : { done: 0, total: ids.length });
    try {
      // Step 1: every selected guest gets a fresh READY message from the active template.
      await prepare(ids);
      onChange();
      if (pc) {
        // PC sender: nothing is sent from here. The messages go in the queue and the PC picks them up.
        let queued = 0;
        let left = 0;
        for (let i = 0; i < ids.length; i += status.maxBatch) {
          const r = await api<SendSummary>("/api/admin/invitations/send", { method: "POST", body: JSON.stringify({ eventId, inviteeIds: ids.slice(i, i + status.maxBatch), confirm: phrase }) });
          queued += r.queued ?? 0;
          left += r.skipped;
        }
        setResult(`Queued ${queued} message(s) for the PC sender.${left ? ` ${left} left as they are (already sent or already in the queue).` : ""} ${pcOnline ? "The PC is sending them now, one every few seconds." : "The PC sender is offline: they wait until you start it on the PC."}`);
        onDone();
        return;
      }
      outer: for (let i = 0; i < ids.length; i += status.maxBatch) {
        const chunk = ids.slice(i, i + status.maxBatch);
        let body: Record<string, unknown> = { eventId, inviteeIds: chunk, confirm: phrase };
        for (;;) {
          const r = await api<SendSummary>("/api/admin/invitations/send", { method: "POST", body: JSON.stringify(body) });
          sent += r.sent;
          failed += r.failed;
          skipped += r.skipped;
          setProgress({ done: Math.min(ids.length, sent + failed + skipped), total: ids.length });
          onChange();
          if (cancel.current) break outer;
          if (r.remainingIds.length === 0) break;
          body = { eventId, messageIds: r.remainingIds, confirm: phrase };
        }
        if (cancel.current) break;
      }
      setResult(`${cancel.current ? "Stopped. " : ""}Sent ${sent}, failed ${failed}, already sent ${skipped}.${failed ? " Use Retry failed for the failed ones." : ""}`);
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
      if (pc) setResult(`Queued ${r.queued ?? 0} failed message(s) again for the PC sender.`);
      else setResult(`Retried: sent ${r.sent}, failed again ${r.failed}.${r.remainingFailed > 0 ? ` ${r.remainingFailed} more failed messages remain: run Retry again.` : ""}`);
    } catch (err) {
      setResult(`Stopped: ${err instanceof Error ? err.message : "retry failed"}`);
    } finally {
      setRunning(false);
      setPhrase("");
      onChange();
    }
  }

  async function cancelQueue() {
    setRunning(true);
    try {
      const r = await api<{ cancelled: number }>("/api/admin/invitations/cancel-queue", { method: "POST", body: JSON.stringify({ eventId }) });
      notify(`${r.cancelled} message(s) taken out of the queue.${pcSending ? " A message the PC already picked up is still sent." : ""}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not cancel the queue");
    } finally {
      setRunning(false);
      onChange();
    }
  }

  /* ---------------------------- manual queue ---------------------------- */

  async function startManual() {
    const list = withPhone.map((id) => invitees.find((i) => i.id === id)!).filter(Boolean);
    if (list.length === 0) return;
    setRunning(true);
    try {
      await prepare(list.map((i) => i.id));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Prepare failed");
    } finally {
      setRunning(false);
    }
    setQueue(list);
    setQi(0);
    setMode("manual");
    setPhrase("");
  }

  const qGuest = mode === "manual" ? queue[qi] : undefined;
  useEffect(() => {
    if (!qGuest) return;
    let alive = true;
    setQText(null);
    api<RenderResult>(`/api/admin/invitations/render-message?inviteeId=${encodeURIComponent(qGuest.id)}`)
      .then((r) => alive && setQText(r))
      .catch(() => alive && notify("Could not prepare the message"));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qGuest?.id]);

  function openWa() {
    if (!qText?.waUrl) return;
    const win = window.open(qText.waUrl, "_blank");
    if (win) win.opener = null;
  }

  async function markAndNext() {
    if (!qGuest) return;
    setQBusy(true);
    try {
      await api("/api/admin/invitations/mark-sent", { method: "POST", body: JSON.stringify({ inviteeIds: [qGuest.id], via: "WHATSAPP" }) });
      onChange();
      if (qi + 1 >= queue.length) {
        notify(`Done: ${queue.length} guest(s) marked as sent.`);
        setMode(null);
        onDone();
      } else {
        setQi(qi + 1);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to mark as sent");
    } finally {
      setQBusy(false);
    }
  }

  const count = mode === "retry" ? failedCount : withPhone.length;
  const seconds = status ? Math.ceil((count * (status.throttleMs + 1000)) / 1000) : 0;
  const canConfirm = phrase === PHRASE && !running && Boolean(status) && !manual && status!.configured && eventOpen && count > 0;
  const noPhone = selected.length - withPhone.length;

  return (
    <div className="sticky bottom-0 z-10 -mx-4 -mb-4 mt-3 border-t border-gray-200 bg-white/95 backdrop-blur px-4 py-3 rounded-b-lg shadow-[0_-4px_12px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={withPhone.length === 0 || running || mode === "manual"}
          onClick={() => (manual ? startManual() : open("send"))}
          className={`${dangerBtn} text-base px-5 py-2.5`}
          title={noPhone ? `${noPhone} selected guest(s) have no phone number and are skipped` : undefined}
        >
          {pc ? `Queue ${withPhone.length} selected for the PC sender` : `Send to ${withPhone.length} selected via WhatsApp`}
        </button>
        <button type="button" disabled={failedCount === 0 || running} onClick={() => open("retry")} className={secondaryBtn}>
          Retry failed ({failedCount})
        </button>
        {pc && pcQueued > 0 && (
          <button type="button" disabled={running} onClick={cancelQueue} className={secondaryBtn} title="Takes the waiting messages out of the queue. Nothing is deleted.">
            Cancel queue ({pcQueued})
          </button>
        )}
        <span className="flex-1" />
        <ProviderPill status={status} />
        <button type="button" onClick={() => void onCheckStatus()} className="text-blue-600 hover:underline text-xs">Check</button>
        <Link href="/admin/invitations/settings" className="text-blue-600 hover:underline text-xs">Connect WhatsApp</Link>
      </div>
      {!eventOpen && <p className="text-xs text-red-700 mt-1">Set the event to Open before sending (Edit event). Guests cannot answer a draft or closed event.</p>}
      {pc && pcBatch.length > 0 && (
        <div className="mt-2" aria-live="polite">
          <div className="h-2 bg-gray-200 rounded overflow-hidden">
            <div className="h-2 bg-green-600 transition-all" style={{ width: `${Math.round(((pcSent + pcFailed) / pcBatch.length) * 100)}%` }} />
          </div>
          <p className={`text-sm mt-1 ${pcOnline || pcQueued + pcSending === 0 ? "text-gray-800" : "text-red-700"}`}>
            Sent {pcSent} of {pcBatch.length}, {pcFailed} failed, {pcOnline ? "PC sender online" : "PC sender offline"}
            {pcQueued + pcSending > 0 ? (pcOnline ? `. ${pcQueued + pcSending} waiting.` : `. ${pcQueued + pcSending} waiting: start the PC sender on the PC.`) : ". Nothing is waiting."}
          </p>
        </div>
      )}

      {(mode === "send" || mode === "retry") && (
        <div className="mt-3 border border-amber-200 bg-amber-50 rounded p-3 text-sm">
          {manual && <p className="text-red-700 mb-2">The provider is set to manual, which cannot send automatically. Connect WhatsApp in the settings, or use the manual queue (Send with the manual provider).</p>}
          {status && !status.configured && !manual && <p className="text-red-700 mb-2">WhatsApp is not connected: {status.error || "missing settings"}. <Link href="/admin/invitations/settings" className="underline">Connect WhatsApp</Link>.</p>}
          {status?.error && status.configured && !manual && <p className="text-amber-800 mb-2">Provider note: {status.error}</p>}
          <p className="text-gray-800 mb-2">
            {pc ? (
              mode === "send" ? (
                <>This prepares {count} message(s) from the active template and puts them in the queue. The <strong>PC sender</strong> then sends <strong>real WhatsApp messages</strong> from the WhatsApp on the PC: each guest&apos;s own card as the image, the text as its caption, one every 3 to 5 seconds. The PC must stay on. You can close this page.{!pcOnline && <strong className="text-red-700"> The PC sender is offline right now: the messages wait until you start it.</strong>}</>
              ) : (
                <>This puts the <strong>{count}</strong> failed message(s) back in the queue for the PC sender.</>
              )
            ) : mode === "send" ? (
              <>Step 1 prepares {count} message(s) from the active template with each guest&apos;s name and links. Step 2 sends <strong>real WhatsApp messages</strong> through <strong>{status?.provider ?? "the provider"}</strong>: each guest&apos;s own card as the image, the text as its caption.</>
            ) : (
              <>This sends again the <strong>{count}</strong> message(s) that failed, through <strong>{status?.provider ?? "the provider"}</strong>.</>
            )}
            {status && status.maxBatch > 0 && !pc && ` Messages go out ${status.throttleMs >= 1000 ? `one every ${status.throttleMs / 1000} seconds` : "with a short pause"}; about ${seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`}. Keep this page open.`}
            {" "}It cannot be undone. Type <code className="font-mono">{PHRASE}</code> to confirm.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <input className={`${inputClass} w-48`} placeholder={PHRASE} value={phrase} onChange={(e) => setPhrase(e.target.value)} disabled={running} />
            <button type="button" disabled={!canConfirm} onClick={mode === "send" ? runSend : runRetry} className={primaryBtn}>
              {running ? (pc ? "Queueing..." : "Sending...") : pc ? "Confirm and queue" : mode === "send" ? "Confirm and send" : "Confirm and retry"}
            </button>
            {running && mode === "send" && !pc && <button type="button" onClick={() => (cancel.current = true)} className={secondaryBtn}>Stop after this batch</button>}
            {!running && <button type="button" onClick={() => { setMode(null); setProgress(null); }} className={secondaryBtn}>Close</button>}
          </div>
          {progress && (
            <div className="mt-3" aria-live="polite">
              <div className="h-2 bg-gray-200 rounded overflow-hidden">
                <div className="h-2 bg-green-600 transition-all" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
              </div>
              <p className="text-xs text-gray-600 mt-1">{progress.done} of {progress.total} processed. The Message column of each row shows READY, SENT or FAILED.</p>
            </div>
          )}
          {result && <p className="mt-2 text-gray-900">{result}</p>}
        </div>
      )}

      {mode === "manual" && qGuest && (
        <div className="mt-3 border border-blue-200 bg-blue-50 rounded p-3 text-sm" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <strong className="text-gray-900">Manual queue: guest {qi + 1} of {queue.length}: {qGuest.name} ({qGuest.phone})</strong>
            <button type="button" onClick={() => setMode(null)} className={smallBtn}>Stop queue</button>
          </div>
          <div className="h-1.5 bg-blue-100 rounded overflow-hidden mb-3"><div className="h-1.5 bg-blue-600" style={{ width: `${Math.round((qi / queue.length) * 100)}%` }} /></div>
          <ol className="grid gap-2 md:grid-cols-3">
            <li className="bg-white rounded border border-blue-100 p-2">
              <p className="text-xs text-gray-500 mb-1">1. Save the card</p>
              <a className={`${primaryBtn} inline-block`} href={`/api/admin/invitations/events/${eventId}/invitees/${qGuest.id}/card?format=jpg`} download>Download card</a>
            </li>
            <li className="bg-white rounded border border-blue-100 p-2">
              <p className="text-xs text-gray-500 mb-1">2. Open WhatsApp with the text, attach the card, press Send</p>
              <button type="button" className={primaryBtn} disabled={!qText?.waUrl} onClick={openWa}>{qText ? "Open WhatsApp" : "Preparing..."}</button>
            </li>
            <li className="bg-white rounded border border-blue-100 p-2">
              <p className="text-xs text-gray-500 mb-1">3. When sent</p>
              <button type="button" className={primaryBtn} disabled={qBusy} onClick={markAndNext}>{qBusy ? "Saving..." : qi + 1 >= queue.length ? "Mark as sent and finish" : "Mark as sent and next"}</button>
              <button type="button" className={`${smallBtn} ml-2`} onClick={() => (qi + 1 >= queue.length ? setMode(null) : setQi(qi + 1))}>Skip</button>
            </li>
          </ol>
          {qText && <pre dir="auto" className="mt-2 whitespace-pre-wrap text-xs bg-white rounded p-2 border border-blue-100 text-gray-800 font-sans max-h-32 overflow-auto">{qText.message}</pre>}
        </div>
      )}
    </div>
  );
}
