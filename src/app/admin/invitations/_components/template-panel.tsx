"use client";

import { useState } from "react";

import { PLACEHOLDERS, eventValuesFor, renderTemplate } from "@/lib/invite-template";
import { api, dangerBtn, inputClass, primaryBtn, secondaryBtn, type InviteEventRow, type Language, type TemplateRow } from "./shared";

export function TemplatePanel({ event, templates, onChange, notify }: { event: InviteEventRow; templates: TemplateRow[]; onChange: () => void; notify: (m: string) => void }) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<{ name: string; language: Language; body: string }>({ name: "", language: "EN", body: "" });
  const [busy, setBusy] = useState(false);

  function startEdit(t: TemplateRow | null) {
    if (t) {
      setEditingId(t.id);
      setDraft({ name: t.name, language: t.language, body: t.body });
    } else {
      setEditingId("new");
      setDraft({ name: "", language: "EN", body: "" });
    }
  }

  async function save() {
    setBusy(true);
    try {
      if (editingId === "new") {
        await api("/api/admin/invitations/templates", { method: "POST", body: JSON.stringify(draft) });
      } else {
        await api(`/api/admin/invitations/templates/${editingId}`, { method: "PUT", body: JSON.stringify(draft) });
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

  const v = eventValuesFor(event, draft.language);
  const preview = renderTemplate(draft.body, {
    name: draft.language === "AR" ? "أحمد" : "Ahmad",
    event: v.event,
    date: v.date,
    location: v.location,
    rsvp_link: "https://example.org/rsvp/xxxxxxxxxxxxxxxxxxxxxxxx",
  });

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold text-gray-900">Message templates</h2>
        <button onClick={() => startEdit(null)} className={secondaryBtn}>New template</button>
      </div>

      <ul className="divide-y divide-gray-100 mb-3">
        {templates.map((t) => (
          <li key={t.id} className="flex items-center justify-between py-2 text-sm">
            <span className="text-gray-900">
              {t.name} <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-700">{t.language}</span>
            </span>
            <span className="flex gap-2">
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
            {PLACEHOLDERS.map((p) => (
              <button key={p} type="button" onClick={() => setDraft({ ...draft, body: `${draft.body}{{${p}}}` })} className="px-2 py-0.5 rounded bg-gray-100 text-xs text-gray-700 hover:bg-gray-200 font-mono">
                {`{{${p}}}`}
              </button>
            ))}
          </div>
          <div>
            <p className="text-xs text-gray-500 mb-1">Preview</p>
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
