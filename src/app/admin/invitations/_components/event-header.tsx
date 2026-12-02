"use client";

import { useState } from "react";
import Link from "next/link";

import { BUILTIN_IMSHI, BUILTIN_STREET, builtinCardImage } from "@/lib/invite-card-config";
import { fromAmmanInputValue, toAmmanInputValue } from "@/lib/invite-template";
import { WhatsAppPill } from "./provider-pill";
import { api, formatDateTime, inputClass, primaryBtn, secondaryBtn, statusBadge, type EventStatus, type InviteEventRow, type ProviderStatusRow } from "./shared";

type CardChoice = "" | "street" | "imshi" | "url";
function cardChoiceOf(v: string): CardChoice {
  if (!v) return "";
  return builtinCardImage(v) ?? "url";
}

export function EventHeader({ event, whatsapp, onChange, notify }: { event: InviteEventRow; whatsapp: ProviderStatusRow | null; onChange: () => void; notify: (m: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    title: event.title,
    titleAr: event.titleAr,
    startsAt: toAmmanInputValue(event.startsAt),
    location: event.location,
    locationAr: event.locationAr,
    description: event.description,
    descriptionAr: event.descriptionAr,
    details: event.details,
    detailsAr: event.detailsAr,
    cardImage: event.cardImage,
    status: event.status as EventStatus,
  });
  const cardChoice = cardChoiceOf(f.cardImage);
  const pickCard = (c: CardChoice) => setF({ ...f, cardImage: c === "" ? "" : c === "street" ? BUILTIN_STREET : c === "imshi" ? BUILTIN_IMSHI : cardChoice === "url" ? f.cardImage : "https://" });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/admin/invitations/events/${event.id}`, {
        method: "PUT",
        body: JSON.stringify({ ...f, cardImage: f.cardImage === "https://" ? "" : f.cardImage, startsAt: f.startsAt ? fromAmmanInputValue(f.startsAt) : null }),
      });
      notify("Event saved");
      setEditing(false);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save event");
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="bg-white rounded-lg shadow p-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">{event.title}</h1>
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(event.status)}`}>{event.status}</span>
          </div>
          {event.titleAr && <p dir="rtl" className="text-gray-700 mt-1">{event.titleAr}</p>}
          <p className="text-sm text-gray-600 mt-2">{formatDateTime(event.startsAt)}{event.location ? ` · ${event.location}` : ""}</p>
          {event.status !== "OPEN" && (
            <p className="text-xs text-gray-500 mt-1">
              {event.status === "DRAFT" ? "Draft: guest links show a not found page until you set the status to Open." : "Closed: guests can see their answer but can no longer change it."}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <WhatsAppPill status={whatsapp} />
            <Link href="/admin/invitations/settings" className={`${primaryBtn} inline-block`}>
              {whatsapp?.state === "ready" ? "WhatsApp settings" : "Connect WhatsApp"}
            </Link>
            <button onClick={() => setEditing(true)} className={secondaryBtn}>Edit event</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="bg-white rounded-lg shadow p-4 grid gap-3 md:grid-cols-2">
      <input className={inputClass} placeholder="Title (English)" required maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <input className={inputClass} dir="rtl" placeholder="العنوان (بالعربية)" maxLength={160} value={f.titleAr} onChange={(e) => setF({ ...f, titleAr: e.target.value })} />
      <input className={inputClass} placeholder="Location (English)" maxLength={200} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
      <input className={inputClass} dir="rtl" placeholder="المكان (بالعربية)" maxLength={200} value={f.locationAr} onChange={(e) => setF({ ...f, locationAr: e.target.value })} />
      <textarea className={`${inputClass} h-20`} placeholder="Description (English)" maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <textarea className={`${inputClass} h-20`} dir="rtl" placeholder="الوصف (بالعربية)" maxLength={2000} value={f.descriptionAr} onChange={(e) => setF({ ...f, descriptionAr: e.target.value })} />
      <input className={inputClass} placeholder="Details line on the card (English): dress code, contact number..." maxLength={300} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} />
      <input className={inputClass} dir="rtl" placeholder="سطر التفاصيل على البطاقة (بالعربية): اللباس، رقم للتواصل..." maxLength={300} value={f.detailsAr} onChange={(e) => setF({ ...f, detailsAr: e.target.value })} />
      <div className="md:col-span-2">
        <label className="block text-xs text-gray-500 mb-1">Card background for this event</label>
        <div className="flex flex-wrap gap-2">
          <select className={`${inputClass} md:w-auto`} value={cardChoice} onChange={(e) => pickCard(e.target.value as CardChoice)}>
            <option value="">As set in the message template</option>
            <option value="street">Luweibdeh street photo (full design)</option>
            <option value="imshi">Imshi ta nimshi poster (name only)</option>
            <option value="url">Image URL or Google Drive file id</option>
          </select>
          {cardChoice === "url" && <input className={`${inputClass} flex-1 min-w-64`} placeholder="https://... or a Drive file id" value={f.cardImage} onChange={(e) => setF({ ...f, cardImage: e.target.value })} />}
        </div>
      </div>
      <div>
        <label className="block text-xs text-gray-500 mb-1">Date and time (Amman)</label>
        <input type="datetime-local" className={inputClass} value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
      </div>
      <div>
        <label className="block text-xs text-gray-500 mb-1">Status</label>
        <select className={inputClass} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as EventStatus })}>
          <option value="DRAFT">Draft (guest links hidden)</option>
          <option value="OPEN">Open (guests can respond)</option>
          <option value="CLOSED">Closed (no more changes)</option>
        </select>
      </div>
      <div className="flex gap-2 md:col-span-2">
        <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Saving..." : "Save"}</button>
        <button type="button" onClick={() => setEditing(false)} className={secondaryBtn}>Cancel</button>
      </div>
    </form>
  );
}
