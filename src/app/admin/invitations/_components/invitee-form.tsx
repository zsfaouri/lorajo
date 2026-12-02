"use client";

import { useState } from "react";

import { api, inputClass, primaryBtn, secondaryBtn, type InviteeRow, type Language, type Rsvp } from "./shared";

export function InviteeForm({ eventId, invitee, onDone, onCancel, notify }: { eventId: string; invitee?: InviteeRow; onDone: () => void; onCancel: () => void; notify: (m: string) => void }) {
  const [f, setF] = useState({
    name: invitee?.name ?? "",
    phone: invitee?.phone ?? "",
    email: invitee?.email ?? "",
    language: (invitee?.language ?? "EN") as Language,
    rsvp: (invitee?.rsvp ?? "PENDING") as Rsvp,
    partySize: invitee?.partySize ?? 1,
  });
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, unknown> = { name: f.name, phone: f.phone, email: f.email, language: f.language };
      if (invitee) {
        if (f.rsvp !== invitee.rsvp) body.rsvp = f.rsvp;
        body.partySize = f.partySize;
      }
      await api(invitee ? `/api/admin/invitations/events/${eventId}/invitees/${invitee.id}` : `/api/admin/invitations/events/${eventId}/invitees`, {
        method: invitee ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      notify(invitee ? "Guest updated" : "Guest added");
      onDone();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save guest");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-3">
      <input className={inputClass} placeholder="Name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <input className={inputClass} placeholder="Phone (e.g. 0791234567)" maxLength={40} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <input className={inputClass} type="email" placeholder="Email" maxLength={160} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <select className={inputClass} value={f.language} onChange={(e) => setF({ ...f, language: e.target.value as Language })}>
        <option value="EN">English</option>
        <option value="AR">Arabic</option>
      </select>
      {invitee && (
        <>
          <select className={inputClass} value={f.rsvp} onChange={(e) => setF({ ...f, rsvp: e.target.value as Rsvp })}>
            <option value="PENDING">Pending</option>
            <option value="YES">Attending</option>
            <option value="NO">Not attending</option>
          </select>
          <input className={inputClass} type="number" min={1} max={10} value={f.partySize} onChange={(e) => setF({ ...f, partySize: Number(e.target.value) })} />
        </>
      )}
      <div className="flex gap-2 md:col-span-3">
        <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Saving..." : invitee ? "Save" : "Add person"}</button>
        <button type="button" onClick={onCancel} className={secondaryBtn}>Cancel</button>
      </div>
    </form>
  );
}
