"use client";

import { useRef, useState } from "react";

import { DEFAULT_CARD_CONFIG, parseCardConfig } from "@/lib/invite-card-config";
import { PLACEHOLDERS, eventValuesFor, renderTemplate } from "@/lib/invite-template";
import { CardEditor, type CardDraft } from "./card-editor";
import { api, dangerBtn, inputClass, primaryBtn, secondaryBtn, smallBtn, type InviteEventRow, type Language, type TemplateRow } from "./shared";

const SAMPLE_LINK = "https://example.org/rsvp/xxxxxxxxxxxxxxxxxxxxxxxx";
// The two answer links first: the default messages offer both choices.
const PLACEHOLDER_ORDER = ["name", "event", "date", "time", "location", "link", "attending_link", "not_attending_link", ...PLACEHOLDERS.filter((p) => !["name", "event", "date", "time", "location", "link", "attending_link", "not_attending_link"].includes(p))] as const;

export function TemplatePanel({ event, templates, onChange, notify }: { event: InviteEventRow; templates: TemplateRow[]; onChange: () => void; notify: (m: string) => void }) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<{ name: string; language: Language; body: string }>({ name: "", language: "EN", body: "" });
  const [card, setCard] = useState<CardDraft>({ cardEnabled: false, cardImageUrl: "", cardConfig: { ...DEFAULT_CARD_CONFIG } });
  const [imageUrl, setImageUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageVersion, setImageVersion] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = templates.find((t) => t.id === editingId) ?? null;
  const hasImage = Boolean(current && (current.mediaUrl || current.mediaDriveId));

  function startEdit(t: TemplateRow | null) {
    if (t) {
      setEditingId(t.id);
      setDraft({ name: t.name, language: t.language, body: t.body });
      setCard({ cardEnabled: t.cardEnabled, cardImageUrl: t.cardImageUrl, cardConfig: parseCardConfig(t.cardConfig) });
    } else {
      setEditingId("new");
      setDraft({ name: "", language: "EN", body: "" });
      setCard({ cardEnabled: false, cardImageUrl: "", cardConfig: { ...DEFAULT_CARD_CONFIG } });
    }
    setImageUrl("");
  }

  async function save() {
    setBusy(true);
    try {
      const payload = { ...draft, cardEnabled: card.cardEnabled, cardImageUrl: card.cardImageUrl === "https://" ? "" : card.cardImageUrl, cardConfig: card.cardConfig };
      if (editingId === "new") {
        await api("/api/admin/invitations/templates", { method: "POST", body: JSON.stringify(payload) });
      } else {
        await api(`/api/admin/invitations/templates/${editingId}`, { method: "PUT", body: JSON.stringify(payload) });
      }
      notify("Template saved");
      setEditingId(null);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save template");
    } finally {
      setBusy(false);
    }
  }

  async function activate(t: TemplateRow) {
    try {
      await api(`/api/admin/invitations/templates/${t.id}`, { method: "PUT", body: JSON.stringify({ isActive: true }) });
      notify(`"${t.name}" is now the active ${t.language === "AR" ? "Arabic" : "English"} template. Use Prepare messages to apply it.`);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to activate");
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this template? This cannot be undone.")) return;
    try {
      await api(`/api/admin/invitations/templates/${id}`, { method: "DELETE" });
      notify("Template deleted");
      if (editingId === id) setEditingId(null);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to delete template");
    }
  }

  async function upload(file: File) {
    if (!current) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/admin/invitations/templates/${current.id}/media`, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      notify("Image saved to Google Drive");
      setImageVersion((v) => v + 1);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function saveImageUrl() {
    if (!current) return;
    setBusy(true);
    try {
      await api(`/api/admin/invitations/templates/${current.id}`, { method: "PUT", body: JSON.stringify({ mediaUrl: imageUrl.trim() }) });
      notify("Image link saved");
      setImageUrl("");
      setImageVersion((v) => v + 1);
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save the image link");
    } finally {
      setBusy(false);
    }
  }

  async function removeImage() {
    if (!current) return;
    try {
      await api(`/api/admin/invitations/templates/${current.id}/media`, { method: "DELETE" });
      notify("Image removed from this template");
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to remove the image");
    }
  }

  const v = eventValuesFor(event, draft.language);
  const preview = renderTemplate(draft.body, {
    name: draft.language === "AR" ? "أحمد" : "Ahmad",
    event: v.event,
    date: v.date,
    time: v.time,
    location: v.location,
    link: SAMPLE_LINK,
    rsvp_link: SAMPLE_LINK,
    attending_link: `${SAMPLE_LINK}?response=YES`,
    not_attending_link: `${SAMPLE_LINK}?response=NO`,
    phone: "962791234567",
  });

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold text-gray-900">Message templates</h2>
        <button onClick={() => startEdit(null)} className={secondaryBtn}>New template</button>
      </div>
      <p className="text-xs text-gray-500 mb-2">One template per language is active. The active template is used by Prepare messages and by sending. Click Prepare messages after changing it.</p>

      <ul className="divide-y divide-gray-100 mb-3">
        {templates.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="text-gray-900">
              {t.name} <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-700">{t.language}</span>
              {t.isActive && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-800">Active</span>}
              {(t.mediaUrl || t.mediaDriveId) && !t.cardEnabled && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-blue-100 text-blue-800">Image</span>}
              {t.cardEnabled && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-purple-100 text-purple-800">Personalised card</span>}
            </span>
            <span className="flex gap-3">
              {!t.isActive && <button onClick={() => activate(t)} className="text-green-700 hover:underline text-sm">Make active</button>}
              <button onClick={() => startEdit(t)} className="text-blue-600 hover:underline text-sm">Edit</button>
              <button onClick={() => remove(t.id)} className="text-red-600 hover:underline text-sm">Delete</button>
            </span>
          </li>
        ))}
        {templates.length === 0 && <li className="py-2 text-sm text-gray-500">No templates. Built-in default wording is used until you add one.</li>}
      </ul>

      {editingId && (
        <div className="border-t border-gray-100 pt-3 grid gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            <input className={inputClass} placeholder="Template name" maxLength={100} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <select className={inputClass} value={draft.language} onChange={(e) => setDraft({ ...draft, language: e.target.value as Language })}>
              <option value="EN">English</option>
              <option value="AR">Arabic</option>
            </select>
          </div>
          <textarea
            className={`${inputClass} h-40`}
            dir={draft.language === "AR" ? "rtl" : "ltr"}
            maxLength={2000}
            value={draft.body}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          />
          <div className="flex flex-wrap gap-1.5">
            {PLACEHOLDER_ORDER.map((p) => (
              <button key={p} type="button" onClick={() => setDraft({ ...draft, body: `${draft.body}{{${p}}}` })} className="px-2 py-0.5 rounded bg-gray-100 text-xs text-gray-700 hover:bg-gray-200 font-mono">
                {`{{${p}}}`}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500">
            {"{{attending_link}}"} and {"{{not_attending_link}}"}: one tap in WhatsApp records that answer and shows the confirmation (the guest can still change it on the page).
            Put both in the message so the guest can choose. {"{{rsvp_link}}"} opens the page with the two buttons and records nothing by itself.
          </p>

          <CardEditor templateId={editingId === "new" ? null : editingId} eventId={event.id} language={draft.language} value={card} onChange={setCard} />

          {editingId !== "new" && current && !card.cardEnabled && (
            <div className="border border-gray-100 rounded p-3 bg-gray-50">
              <p className="text-sm font-medium text-gray-800 mb-2">Static image (sent with the message as the caption)</p>
              {hasImage ? (
                <div className="flex flex-wrap items-start gap-3 mb-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/admin/invitations/templates/${current.id}/media?v=${imageVersion}`} alt="Template image" className="h-32 w-auto rounded border border-gray-200 bg-white" />
                  <div className="text-xs text-gray-600">
                    <div>{current.mediaName || current.mediaUrl.slice(0, 60)}</div>
                    <button type="button" onClick={removeImage} className={`${smallBtn} mt-2`}>Remove image</button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-gray-500 mb-2">No image. The message is sent as text only.</p>
              )}
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="text-sm" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
                <span className="text-xs text-gray-500">JPEG or PNG, up to 3 MB. Uploaded to the Google Drive events folder, never stored in the database.</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <input className={`${inputClass} flex-1 min-w-64`} placeholder="Or paste an image link (for example Copy URL from the Media tab)" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
                <button type="button" onClick={saveImageUrl} disabled={busy || !imageUrl.trim()} className={secondaryBtn}>Use link</button>
              </div>
            </div>
          )}
          {editingId === "new" && !card.cardEnabled && <p className="text-xs text-gray-500">Save the template first, then edit it to add a static image.</p>}

          <div>
            <p className="text-xs text-gray-500 mb-1">Preview (sample guest and links{hasImage ? ", image shown above" : ""})</p>
            <pre dir={draft.language === "AR" ? "rtl" : "ltr"} className="whitespace-pre-wrap text-sm bg-gray-50 rounded p-3 text-gray-800 font-sans">{preview}</pre>
          </div>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || !draft.name.trim() || !draft.body.trim()} className={primaryBtn}>{busy ? "Saving..." : "Save template"}</button>
            <button onClick={() => setEditingId(null)} className={secondaryBtn}>Cancel</button>
            {editingId !== "new" && <button onClick={() => remove(editingId)} className={dangerBtn}>Delete</button>}
          </div>
        </div>
      )}
    </div>
  );
}
