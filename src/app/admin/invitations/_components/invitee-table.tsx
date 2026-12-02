"use client";

import { useMemo, useState } from "react";

import { SendPanel } from "./send-panel";
import { api, formatDateTime, inputClass, messageChip, primaryBtn, secondaryBtn, smallBtn, statusBadge, type Channel, type InviteEventRow, type InviteeRow, type Language, type Rsvp, type TemplateRow } from "./shared";
import { InviteeForm } from "./invitee-form";

type RenderResult = { message: string; rsvpLink: string; waUrl: string | null; hasPhone: boolean };

export function InviteeTable({
  event,
  invitees,
  templates,
  rsvpFilter,
  onRsvpFilterChange,
  onChange,
  notify,
}: {
  event: InviteEventRow;
  invitees: InviteeRow[];
  templates: TemplateRow[];
  /** Owned by the page so the stat cards can set it. */
  rsvpFilter: "ALL" | Rsvp;
  onRsvpFilterChange: (f: "ALL" | Rsvp) => void;
  onChange: () => void;
  notify: (m: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [langFilter, setLangFilter] = useState<"ALL" | Language>("ALL");
  const [sentFilter, setSentFilter] = useState<"ALL" | "SENT" | "NOT_SENT" | "FAILED">("ALL");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tpl, setTpl] = useState<Record<Language, string>>({ EN: "", AR: "" });
  const [awaitingSent, setAwaitingSent] = useState<InviteeRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkVia, setBulkVia] = useState<Channel>("WHATSAPP");
  const [bulkPhrase, setBulkPhrase] = useState("");
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invitees.filter((i) => {
      if (rsvpFilter !== "ALL" && i.rsvp !== rsvpFilter) return false;
      if (langFilter !== "ALL" && i.language !== langFilter) return false;
      if (sentFilter === "SENT" && !i.sentAt) return false;
      if (sentFilter === "NOT_SENT" && i.sentAt) return false;
      if (sentFilter === "FAILED" && i.message?.status !== "FAILED") return false;
      if (q && !`${i.name} ${i.phone ?? ""} ${i.email ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [invitees, search, rsvpFilter, langFilter, sentFilter]);

  const templateFor = (lang: Language) => tpl[lang] || undefined;
  const renderUrl = (i: InviteeRow) =>
    `/api/admin/invitations/render-message?inviteeId=${encodeURIComponent(i.id)}${templateFor(i.language) ? `&templateId=${encodeURIComponent(templateFor(i.language)!)}` : ""}`;

  async function openWhatsApp(i: InviteeRow) {
    // Open the tab synchronously so popup blockers allow it, then point it at wa.me.
    const win = window.open("about:blank", "_blank");
    if (win) win.opener = null;
    try {
      const r = await api<RenderResult>(renderUrl(i));
      if (!r.waUrl || !r.hasPhone) {
        win?.close();
        notify("This guest has no phone number");
        return;
      }
      if (win) win.location.href = r.waUrl;
      else window.location.href = r.waUrl;
      setAwaitingSent(i);
    } catch (err) {
      win?.close();
      notify(err instanceof Error ? err.message : "Could not prepare the message");
    }
  }

  async function copyMessage(i: InviteeRow) {
    try {
      const r = await api<RenderResult>(renderUrl(i));
      await navigator.clipboard.writeText(r.message);
      notify("Message copied");
    } catch {
      notify("Could not copy the message");
    }
  }

  const cardOn = templates.some((t) => t.cardEnabled);

  async function copyCardLink(i: InviteeRow) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/api/invite-card/${i.token}`);
      notify("Card link copied");
    } catch {
      notify("Could not copy the card link");
    }
  }

  async function copyLink(i: InviteeRow) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/rsvp/${i.token}`);
      notify("Link copied");
    } catch {
      notify("Could not copy the link");
    }
  }

  async function markSent(ids: string[], via: Channel, confirm?: string) {
    setBusy(true);
    try {
      const r = await api<{ updated: number }>("/api/admin/invitations/mark-sent", {
        method: "POST",
        body: JSON.stringify({ inviteeIds: ids, via, confirm }),
      });
      notify(`Marked ${r.updated} as sent`);
      setAwaitingSent(null);
      setBulkOpen(false);
      setBulkPhrase("");
      setSelected(new Set());
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to mark as sent");
    } finally {
      setBusy(false);
    }
  }

  async function remove(i: InviteeRow) {
    if (!confirm(`Delete ${i.name}? This cannot be undone.`)) return;
    try {
      await api(`/api/admin/invitations/events/${event.id}/invitees/${i.id}`, { method: "DELETE" });
      notify("Guest deleted");
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to delete");
    }
  }

  const allVisibleSelected = filtered.length > 0 && filtered.every((i) => selected.has(i.id));
  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) filtered.forEach((i) => next.delete(i.id));
      else filtered.forEach((i) => next.add(i.id));
      return next;
    });
  }
  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const tplOptions = (lang: Language) => templates.filter((t) => t.language === lang);

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="text-lg font-semibold text-gray-900">Guests ({invitees.length})</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setAdding((v) => !v)} className={secondaryBtn}>{adding ? "Close form" : "Add person"}</button>
          <select
            className="border border-gray-300 rounded px-2 py-2 text-sm"
            value=""
            aria-label="Export"
            onChange={(e) => {
              if (e.target.value) window.location.href = `/api/admin/invitations/events/${event.id}/export${e.target.value === "ALL" ? "" : `?rsvp=${e.target.value}`}`;
            }}
          >
            <option value="">Export CSV...</option>
            <option value="ALL">All guests</option>
            <option value="YES">Attending</option>
            <option value="NO">Not attending</option>
            <option value="PENDING">No response</option>
          </select>
          <a href={`/api/admin/invitations/events/${event.id}/backup`} className={secondaryBtn} title="Full JSON copy of this event, its guests and messages">Backup (JSON)</a>
          <button onClick={() => setBulkOpen((v) => !v)} disabled={selected.size === 0} className={secondaryBtn} title="Only records that you already sent the invitation yourself">
            Mark selected as sent ({selected.size})
          </button>
        </div>
      </div>

      <SendPanel
        eventId={event.id}
        eventOpen={event.status === "OPEN"}
        selected={Array.from(selected)}
        invitees={invitees}
        failedCount={invitees.filter((i) => i.message?.status === "FAILED").length}
        cardOn={cardOn}
        onChange={onChange}
        notify={notify}
        onDone={() => setSelected(new Set())}
      />

      {adding && (
        <div className="border border-gray-100 rounded p-3 mb-3 bg-gray-50">
          <InviteeForm eventId={event.id} onCancel={() => setAdding(false)} onDone={() => { setAdding(false); onChange(); }} notify={notify} />
        </div>
      )}

      {bulkOpen && selected.size > 0 && (
        <div className="border border-amber-200 bg-amber-50 rounded p-3 mb-3 text-sm">
          <p className="text-gray-800 mb-2">
            This only records that you already sent the invitation to <strong>{selected.size}</strong> selected guest(s). Nothing is sent from here. Type <code className="font-mono">SEND SELECTED</code> to confirm.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <select className="border border-gray-300 rounded px-2 py-2 text-sm" value={bulkVia} onChange={(e) => setBulkVia(e.target.value as Channel)}>
              <option value="WHATSAPP">WhatsApp</option>
              <option value="EMAIL">Email</option>
              <option value="MANUAL">Other</option>
            </select>
            <input className="border border-gray-300 rounded px-3 py-2 text-sm w-48" placeholder="SEND SELECTED" value={bulkPhrase} onChange={(e) => setBulkPhrase(e.target.value)} />
            <button disabled={busy || bulkPhrase !== "SEND SELECTED"} onClick={() => markSent(Array.from(selected), bulkVia, bulkPhrase)} className={primaryBtn}>
              Confirm
            </button>
            <button onClick={() => { setBulkOpen(false); setBulkPhrase(""); }} className={secondaryBtn}>Cancel</button>
          </div>
        </div>
      )}

      {awaitingSent && (
        <div className="border border-blue-200 bg-blue-50 rounded p-3 mb-3 text-sm flex flex-wrap items-center gap-3">
          <span className="text-gray-800">WhatsApp opened for <strong>{awaitingSent.name}</strong>. Did you send the message?</span>
          <button disabled={busy} onClick={() => markSent([awaitingSent.id], "WHATSAPP")} className={primaryBtn}>Mark as sent</button>
          <button onClick={() => setAwaitingSent(null)} className={secondaryBtn}>Not yet</button>
        </div>
      )}

      <div className="grid gap-2 md:grid-cols-6 mb-3">
        <input className={`${inputClass} md:col-span-2`} placeholder="Search name, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={inputClass} value={rsvpFilter} onChange={(e) => onRsvpFilterChange(e.target.value as "ALL" | Rsvp)} aria-label="RSVP filter">
          <option value="ALL">All RSVPs</option>
          <option value="PENDING">Pending</option>
          <option value="YES">Attending</option>
          <option value="NO">Not attending</option>
        </select>
        <select className={inputClass} value={langFilter} onChange={(e) => setLangFilter(e.target.value as "ALL" | Language)}>
          <option value="ALL">All languages</option>
          <option value="EN">English</option>
          <option value="AR">Arabic</option>
        </select>
        <select className={inputClass} value={sentFilter} onChange={(e) => setSentFilter(e.target.value as "ALL" | "SENT" | "NOT_SENT" | "FAILED")}>
          <option value="ALL">Sent and not sent</option>
          <option value="SENT">Sent</option>
          <option value="NOT_SENT">Not sent</option>
          <option value="FAILED">Send failed</option>
        </select>
      </div>

      <div className="grid gap-2 md:grid-cols-2 mb-3 text-sm text-gray-700">
        {(["EN", "AR"] as const).map((lang) => (
          <label key={lang} className="flex items-center gap-2">
            <span className="whitespace-nowrap">{lang === "EN" ? "English template" : "Arabic template"}</span>
            <select className={inputClass} value={tpl[lang]} onChange={(e) => setTpl({ ...tpl, [lang]: e.target.value })}>
              <option value="">Active {lang} template</option>
              {tplOptions(lang).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-8 text-gray-500">{invitees.length === 0 ? "No guests yet. Add a person or import a list." : "No guests match the filters."}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="px-3 py-3"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label="Select all visible" /></th>
                {["Name", "Phone", "Lang", "RSVP", "Guests", "Responded", "Message", ""].map((h) => (
                  <th key={h} className="text-left px-3 py-3 font-medium text-gray-700 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) =>
                editingId === i.id ? (
                  <tr key={i.id} className="border-b border-gray-100 bg-gray-50">
                    <td colSpan={10} className="p-3">
                      <InviteeForm eventId={event.id} invitee={i} onCancel={() => setEditingId(null)} onDone={() => { setEditingId(null); onChange(); }} notify={notify} />
                    </td>
                  </tr>
                ) : (
                  <tr key={i.id} className="border-b border-gray-100 hover:bg-gray-50 align-top">
                    <td className="px-3 py-3"><input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.name}`} /></td>
                    <td className="px-3 py-3 text-gray-900">
                      <div className="font-medium">{i.name}</div>
                      {i.email && <div className="text-xs text-gray-500">{i.email}</div>}
                      {i.note && <div className="text-xs text-gray-500 mt-0.5">Note: {i.note}</div>}
                    </td>
                    <td className="px-3 py-3 text-gray-600 whitespace-nowrap">{i.phone ?? "None"}</td>
                    <td className="px-3 py-3 text-gray-600">{i.language}</td>
                    <td className="px-3 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(i.rsvp)}`}>{i.rsvp}</span></td>
                    <td className="px-3 py-3 text-gray-600">{i.rsvp === "YES" ? i.partySize : "-"}</td>
                    <td className="px-3 py-3 text-gray-600 whitespace-nowrap text-xs" title={i.respondedAt ? new Date(i.respondedAt).toISOString() : "No answer yet"}>
                      {i.respondedAt ? formatDateTime(i.respondedAt) : "-"}
                    </td>
                    <td className="px-3 py-3 text-gray-600 whitespace-nowrap">
                      {(() => {
                        const m = i.message;
                        const status = m?.status ?? (i.sentAt ? "SENT" : "NONE");
                        const tip = m?.error
                          ? m.error
                          : i.sentAt
                            ? `Sent ${new Date(i.sentAt).toLocaleString()}${i.sentVia ? ` (${i.sentVia.toLowerCase()})` : ""}`
                            : m
                              ? `Prepared${m.attempts ? `, ${m.attempts} attempt(s)` : ""}`
                              : "Not prepared";
                        return (
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${messageChip(status)}`} title={tip}>
                            {status === "NONE" ? "NOT PREPARED" : status}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button className={smallBtn} disabled={!i.phone} title={i.phone ? "" : "No phone number"} onClick={() => openWhatsApp(i)}>Open WhatsApp</button>
                        <button className={smallBtn} onClick={() => copyLink(i)}>Copy link</button>
                        <button className={smallBtn} onClick={() => copyMessage(i)}>Copy message</button>
                        {cardOn && (
                          <a className={smallBtn} href={`/api/admin/invitations/events/${event.id}/invitees/${i.id}/card`} download title="Download this guest's personalised card (PNG) to attach it in WhatsApp">
                            Download card
                          </a>
                        )}
                        {cardOn && <button className={smallBtn} onClick={() => copyCardLink(i)} title="Public link to this guest's card image">Copy card link</button>}
                        <button className={smallBtn} onClick={() => setEditingId(i.id)}>Edit</button>
                        <button className="px-2.5 py-1 rounded text-xs font-medium bg-red-50 text-red-700 hover:bg-red-100" onClick={() => remove(i)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
