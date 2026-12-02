"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { fromAmmanInputValue } from "@/lib/invite-template";
import {
  Toast,
  api,
  formatDateTime,
  inputClass,
  primaryBtn,
  secondaryBtn,
  statusBadge,
  type InviteEventRow,
} from "./_components/shared";

export default function InvitationsPage() {
  const [events, setEvents] = useState<InviteEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title: "", titleAr: "", startsAt: "", location: "", locationAr: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEvents(await api<InviteEventRow[]>("/api/admin/invitations/events"));
    } catch {
      setToast("Failed to load events");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/api/admin/invitations/events", {
        method: "POST",
        body: JSON.stringify({
          title: form.title,
          titleAr: form.titleAr,
          location: form.location,
          locationAr: form.locationAr,
          startsAt: form.startsAt ? fromAmmanInputValue(form.startsAt) : null,
        }),
      });
      setForm({ title: "", titleAr: "", startsAt: "", location: "", locationAr: "" });
      setShowForm(false);
      setToast("Event created");
      load();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to create event");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Invitations</h1>
        <div className="flex gap-2">
          <Link href="/admin/invitations/settings" className={secondaryBtn}>WhatsApp settings</Link>
          <button onClick={() => setShowForm((v) => !v)} className={primaryBtn}>
            {showForm ? "Cancel" : "New Event"}
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={create} className="bg-white rounded-lg shadow p-4 mb-6 grid gap-3 md:grid-cols-2">
          <input className={inputClass} placeholder="Title (English)" required maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input className={inputClass} dir="rtl" placeholder="العنوان (بالعربية)" maxLength={160} value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
          <input className={inputClass} placeholder="Location (English)" maxLength={200} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          <input className={inputClass} dir="rtl" placeholder="المكان (بالعربية)" maxLength={200} value={form.locationAr} onChange={(e) => setForm({ ...form, locationAr: e.target.value })} />
          <div>
            <label className="block text-xs text-gray-500 mb-1">Date and time (Amman)</label>
            <input type="datetime-local" className={inputClass} value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
          </div>
          <div className="flex items-end">
            <button type="submit" disabled={saving} className={primaryBtn}>
              {saving ? "Creating..." : "Create Event"}
            </button>
          </div>
        </form>
      )}

      {loading && <div className="text-center py-12 text-gray-500">Loading events...</div>}
      {!loading && events.length === 0 && <div className="text-center py-12 text-gray-500">No invitation events yet.</div>}

      {!loading && events.length > 0 && (
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                {["Event", "Date", "Status", "Invited", "Sent", "Yes", "No", "Pending", "Guests attending", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-3 font-medium text-gray-700 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-900 font-medium">{ev.title}</td>
                  <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{formatDateTime(ev.startsAt)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(ev.status)}`}>{ev.status}</span>
                  </td>
                  <td className="px-4 py-3 text-gray-700">{ev.stats.invited}</td>
                  <td className="px-4 py-3 text-gray-700">{ev.stats.sent}</td>
                  <td className="px-4 py-3 text-gray-700">{ev.stats.yes}</td>
                  <td className="px-4 py-3 text-gray-700">{ev.stats.no}</td>
                  <td className="px-4 py-3 text-gray-700">{ev.stats.pending}</td>
                  <td className="px-4 py-3 text-gray-700">{ev.stats.guestsAttending}</td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/admin/invitations/${ev.id}`} className={secondaryBtn}>
                      Manage
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
