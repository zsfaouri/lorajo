"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { EventHeader } from "../_components/event-header";
import { ImportPanel } from "../_components/import-panel";
import { InviteeTable } from "../_components/invitee-table";
import { MessagePanel } from "../_components/message-panel";
import { ResponsesPanel, type ResponseList } from "../_components/responses-panel";
import { TemplatePanel } from "../_components/template-panel";
import { Toast, api, type InviteEventRow, type InviteeRow, type ProviderStatusRow, type Rsvp, type TemplateRow } from "../_components/shared";

function StatCard({ label, value, onClick, active, hint }: { label: string; value: number; onClick?: () => void; active?: boolean; hint?: string }) {
  const body = (
    <>
      <div className="text-xs uppercase tracking-wide text-gray-500">{label}</div>
      <div className="text-2xl font-bold text-gray-900 mt-1">{value}</div>
    </>
  );
  if (!onClick) return <div className="bg-white rounded-lg shadow p-4">{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-pressed={active}
      className={`bg-white rounded-lg shadow p-4 text-left hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 ${active ? "ring-2 ring-gray-900" : ""}`}
    >
      {body}
    </button>
  );
}

export default function InvitationEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [event, setEvent] = useState<InviteEventRow | null>(null);
  const [invitees, setInvitees] = useState<InviteeRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Shared between the stat cards, the Responses lists and the guest table filter.
  const [rsvpFilter, setRsvpFilter] = useState<"ALL" | Rsvp>("ALL");
  const [activeList, setActiveList] = useState<ResponseList>("YES");
  // WhatsApp connection, shown in the header pill and used by the send bar.
  const [whatsapp, setWhatsapp] = useState<ProviderStatusRow | null>(null);
  const checkWhatsApp = useCallback(async (quiet = false) => {
    try {
      setWhatsapp(await api<ProviderStatusRow>("/api/admin/invitations/status"));
    } catch (err) {
      if (!quiet) setToast(err instanceof Error ? err.message : "Could not check the WhatsApp connection");
    }
  }, []);
  const checkWhatsAppNow = useCallback(() => checkWhatsApp(false), [checkWhatsApp]);

  function showList(list: ResponseList) {
    setRsvpFilter(list);
    setActiveList(list);
    document.getElementById("responses")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const load = useCallback(async () => {
    try {
      const [ev, inv, tpl] = await Promise.all([
        api<InviteEventRow>(`/api/admin/invitations/events/${id}`),
        api<InviteeRow[]>(`/api/admin/invitations/events/${id}/invitees`),
        api<TemplateRow[]>("/api/admin/invitations/templates"),
      ]);
      setEvent(ev);
      setInvitees(inv);
      setTemplates(tpl);
      setFailed(false);
      setUpdatedAt(new Date());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
    void checkWhatsApp();
  }, [load, checkWhatsApp]);

  // Live results: refresh every 10 seconds while the tab is visible, every 4 seconds while the
  // PC sender has messages waiting or in hand. With the PC sender its online state is refreshed too.
  const queueActive = invitees.some((i) => i.message?.status === "QUEUED" || i.message?.status === "SENDING");
  const pcProvider = whatsapp?.provider === "pc";
  const refreshMs = queueActive ? 4_000 : 10_000;
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      load();
      if (pcProvider) void checkWhatsApp(true);
    }, refreshMs);
    return () => clearInterval(timer);
  }, [load, checkWhatsApp, pcProvider, refreshMs]);

  async function deleteEvent() {
    if (!event) return;
    if (!confirm(`Delete "${event.title}" and all of its guests? This cannot be undone.`)) return;
    try {
      await api(`/api/admin/invitations/events/${id}`, { method: "DELETE" });
      window.location.href = "/admin/invitations";
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to delete event");
    }
  }

  if (loading) return <div className="text-center py-12 text-gray-500">Loading...</div>;
  if (failed || !event) {
    return (
      <div className="text-center py-12 text-gray-600">
        Event not found. <Link href="/admin/invitations" className="text-blue-600 hover:underline">Back to invitations</Link>
      </div>
    );
  }

  const s = event.stats;
  return (
    <div className="space-y-6">
      {/* Order of the page, top to bottom: header with the WhatsApp connection, counters and
          responses, the message, the guests with the send bar, then import and advanced. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/admin/invitations" className="text-sm text-blue-600 hover:underline">Back to invitations</Link>
        <span className="text-xs text-gray-500" aria-live="off">
          <span className="inline-block w-2 h-2 rounded-full bg-green-500 mr-1 align-middle" />
          Live, refreshes every {refreshMs / 1000} s{updatedAt ? `. Updated ${updatedAt.toLocaleTimeString()}` : ""}
        </span>
      </div>
      <EventHeader key={`${event.id}-${event.title}-${event.status}-${event.startsAt}-${event.cardImage}`} event={event} whatsapp={whatsapp} onChange={load} notify={setToast} />

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3" aria-label="RSVP results">
        <StatCard label="Invited" value={s.invited} />
        <StatCard label="Sent" value={s.sent} />
        <StatCard label="Attending" value={s.yes} active={activeList === "YES" && rsvpFilter === "YES"} onClick={() => showList("YES")} hint="Show the attending list" />
        <StatCard label="Not attending" value={s.no} active={activeList === "NO" && rsvpFilter === "NO"} onClick={() => showList("NO")} hint="Show the not attending list" />
        <StatCard label="Pending" value={s.pending} active={activeList === "PENDING" && rsvpFilter === "PENDING"} onClick={() => showList("PENDING")} hint="Show who has not answered yet" />
        <StatCard label="Guests attending" value={s.guestsAttending} onClick={() => showList("YES")} hint="Show the attending list" />
      </div>
      <div className={`grid gap-3 ${pcProvider || queueActive ? "grid-cols-2 md:grid-cols-4" : "grid-cols-3"}`} aria-label="Message status">
        <StatCard label="Messages ready" value={invitees.filter((i) => i.message?.status === "READY").length} />
        {(pcProvider || queueActive) && <StatCard label="In the queue" value={invitees.filter((i) => i.message?.status === "QUEUED" || i.message?.status === "SENDING").length} />}
        <StatCard label="Messages sent" value={invitees.filter((i) => i.message?.status === "SENT").length} />
        <StatCard label="Messages failed" value={invitees.filter((i) => i.message?.status === "FAILED").length} />
      </div>

      <ResponsesPanel event={event} invitees={invitees} active={activeList} onActiveChange={setActiveList} />

      <MessagePanel event={event} templates={templates} invitees={invitees} onChange={load} notify={setToast} />

      <InviteeTable event={event} invitees={invitees} whatsapp={whatsapp} onCheckWhatsApp={checkWhatsAppNow} rsvpFilter={rsvpFilter} onRsvpFilterChange={setRsvpFilter} onChange={load} notify={setToast} />
      <ImportPanel eventId={id} onDone={load} notify={setToast} />

      <details className="bg-white rounded-lg shadow">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gray-700">Advanced: all message templates</summary>
        <div className="border-t border-gray-100">
          <TemplatePanel event={event} templates={templates} onChange={load} notify={setToast} />
        </div>
      </details>

      <div className="pt-2">
        <button onClick={deleteEvent} className="px-4 py-2 rounded text-sm font-medium bg-red-600 text-white hover:bg-red-700">Delete event</button>
      </div>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
