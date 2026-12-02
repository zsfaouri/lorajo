"use client";

import { useEffect, useState, useCallback } from "react";

import { FieldForm } from "@/components/admin/field-form";
import { buildPatch, toFormValues, type FormValues } from "@/lib/content-form";
import { FOOTER_LINKS_FIELD, SECTION_SCHEMAS, type FieldDef } from "@/lib/content-schema";

const FOOTER_FIELDS: readonly FieldDef[] = SECTION_SCHEMAS.footer.fields;
const FORM_FIELDS: readonly FieldDef[] = [...FOOTER_FIELDS, FOOTER_LINKS_FIELD];
const FORM_DEFAULTS = toFormValues(FORM_FIELDS, {}, {});

function formValuesFor(item: { content: unknown; links: unknown }): FormValues {
  const content = item.content && typeof item.content === "object" && !Array.isArray(item.content) ? (item.content as Record<string, unknown>) : {};
  return { ...toFormValues(FOOTER_FIELDS, content, {}), ...toFormValues([FOOTER_LINKS_FIELD], { links: item.links }, {}) };
}

type Locale = "EN" | "AR";

interface FooterColumn {
  id: string;
  locale: Locale;
  title: string;
  sortOrder: number;
  content: any;
  links: any;
}

interface Toast {
  id: number;
  message: string;
  type: "success" | "error";
}

let toastCounter = 0;

export default function FooterPage() {
  const [locale, setLocale] = useState<Locale>("EN");
  const [allItems, setAllItems] = useState<FooterColumn[]>([]);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Inline editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editInitial, setEditInitial] = useState<FormValues>({});
  const [editValues, setEditValues] = useState<FormValues>({});
  const [editResets, setEditResets] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);

  // Add form
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);

  const addToast = useCallback((message: string, type: "success" | "error") => {
    const id = ++toastCounter;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3000);
  }, []);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/footer");
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      setAllItems(data);
    } catch {
      addToast("Failed to load footer columns", "error");
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const items = allItems.filter((item) => item.locale === locale);

  function startEdit(item: FooterColumn) {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditContent(JSON.stringify(item.content, null, 2));
    const values = formValuesFor(item);
    setEditInitial(values);
    setEditValues(values);
    setEditResets(new Set());
    setJsonError(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditTitle("");
    setEditContent("");
    setEditInitial({});
    setEditValues({});
    setEditResets(new Set());
    setJsonError(null);
  }

  /** Saves the form: only the fields that were changed are sent; the rest of the stored column is untouched. */
  async function saveEdit(id: string) {
    const patch = buildPatch(FOOTER_FIELDS, editInitial, editValues, editResets);
    const linksChanged = JSON.stringify(editInitial.links) !== JSON.stringify(editValues.links);
    await sendUpdate(id, { title: editTitle, patch, ...(linksChanged ? { links: editValues.links } : {}) });
  }

  /** Advanced (JSON): replaces the stored content of the column. */
  async function saveRawContent(id: string) {
    let parsedContent: unknown;
    try {
      parsedContent = JSON.parse(editContent);
    } catch {
      setJsonError("The content is not valid JSON");
      return;
    }
    await sendUpdate(id, { title: editTitle, rawContent: parsedContent });
  }

  async function sendUpdate(id: string, body: Record<string, unknown>) {
    setJsonError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/footer/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(typeof data?.error === "string" ? data.error : "Failed to update footer column");
      }
      addToast("Footer saved. The site is updated.", "success");
      cancelEdit();
      await fetchItems();
    } catch (caught) {
      addToast(caught instanceof Error ? caught.message : "Failed to update footer column", "error");
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(id: string) {
    if (!confirm("Are you sure you want to delete this footer column?")) return;
    try {
      const res = await fetch(`/api/admin/footer/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      addToast("Footer column deleted", "success");
      await fetchItems();
    } catch {
      addToast("Failed to delete footer column", "error");
    }
  }

  async function addColumn() {
    if (!newTitle.trim()) return;
    setAdding(true);
    try {
      const res = await fetch("/api/admin/footer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, title: newTitle }),
      });
      if (!res.ok) throw new Error("Failed to create");
      addToast("Footer column added. Press Edit to fill it in.", "success");
      setNewTitle("");
      setShowAdd(false);
      await fetchItems();
    } catch {
      addToast("Failed to add footer column", "error");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Footer</h1>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700"
        >
          {showAdd ? "Cancel" : "Add Column"}
        </button>
      </div>

      {/* Locale Tabs */}
      <div className="flex gap-2 mb-6">
        {(["EN", "AR"] as Locale[]).map((loc) => (
          <button
            key={loc}
            onClick={() => { setLocale(loc); cancelEdit(); setShowAdd(false); }}
            className={`px-4 py-2 rounded text-sm font-medium ${
              locale === loc
                ? "bg-blue-600 text-white hover:bg-blue-700"
                : "bg-gray-200 text-gray-700"
            }`}
          >
            {loc}
          </button>
        ))}
      </div>

      {/* Add Form */}
      {showAdd && (
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Add Footer Column</h2>
          <div className="space-y-4">
            <div>
              <label htmlFor="footer-new-title" className="block text-sm font-medium text-gray-700 mb-1">Title</label>
              <input
                id="footer-new-title"
                type="text"
                dir="auto"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g. LORA"
              />
              <p className="mt-1 text-xs text-gray-500">The site shows the first column: its title is the large name in the footer. After adding, press Edit to fill in the texts.</p>
            </div>
          </div>
          <div className="mt-2 text-sm text-gray-500">Locale: {locale}</div>
          <div className="mt-4 flex gap-2">
            <button
              onClick={addColumn}
              disabled={adding || !newTitle.trim()}
              className="px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {adding ? "Adding..." : "Add"}
            </button>
            <button
              onClick={() => { setShowAdd(false); setNewTitle(""); }}
              className="px-4 py-2 rounded text-sm font-medium bg-gray-200 text-gray-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Items List */}
      {loading ? (
        <div className="text-sm text-gray-500">Loading...</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-lg shadow p-6 text-sm text-gray-500">
          No footer columns found for {locale}.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.id} className="bg-white rounded-lg shadow p-6">
              {editingId === item.id ? (
                /* Inline Edit Mode */
                <div>
                  {jsonError && (
                    <div className="bg-red-50 text-red-600 text-sm rounded-md p-3 mb-4">{jsonError}</div>
                  )}
                  <div className="space-y-5">
                    <div>
                      <label htmlFor="footer-edit-title" className="block text-sm font-medium text-gray-800 mb-1">Title (the large name in the footer)</label>
                      <input
                        id="footer-edit-title"
                        type="text"
                        dir="auto"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      />
                    </div>
                    <FieldForm
                      fields={FORM_FIELDS}
                      values={editValues}
                      defaults={FORM_DEFAULTS}
                      resetKeys={editResets}
                      idPrefix="footer"
                      onChange={(key, value) => {
                        setEditValues((prev) => ({ ...prev, [key]: value }));
                        setEditResets((prev) => {
                          const next = new Set(prev);
                          next.delete(key);
                          return next;
                        });
                      }}
                      onReset={(key) => {
                        setEditValues((prev) => ({ ...prev, [key]: FORM_DEFAULTS[key] }));
                        if (key !== "links") setEditResets((prev) => new Set(prev).add(key));
                      }}
                    />
                    <p className="text-xs text-gray-500">The copyright line and the icon descriptions are in Site texts, group Footer.</p>
                    <details className="rounded border border-gray-200">
                      <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-gray-500">Advanced (JSON)</summary>
                      <div className="space-y-3 border-t border-gray-200 p-3">
                        <label htmlFor="footer-edit-json" className="block text-xs font-medium text-gray-700">Content (JSON). For technical use: this replaces the stored content of the column.</label>
                        <textarea
                          id="footer-edit-json"
                          dir="ltr"
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          rows={6}
                          className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-mono"
                        />
                        <button onClick={() => saveRawContent(item.id)} disabled={saving} className="px-3 py-1.5 rounded text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                          Save JSON
                        </button>
                      </div>
                    </details>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      onClick={() => saveEdit(item.id)}
                      disabled={saving}
                      className="px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save"}
                    </button>
                    <button
                      onClick={cancelEdit}
                      className="px-4 py-2 rounded text-sm font-medium bg-gray-200 text-gray-700"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                /* Display Mode */
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-gray-900">{item.title}</div>
                    <div className="text-sm text-gray-500 mt-1">
                      {Array.isArray(item.links) ? `${item.links.length} link(s)` : "No links"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => startEdit(item)}
                      className="px-4 py-2 rounded text-sm font-medium bg-gray-200 text-gray-700"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => deleteItem(item.id)}
                      className="px-4 py-2 rounded text-sm font-medium bg-red-600 text-white"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 flex flex-col gap-2 z-50">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`px-4 py-3 rounded-lg shadow-lg text-sm font-medium text-white ${
              toast.type === "success" ? "bg-green-600" : "bg-red-600"
            }`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}
