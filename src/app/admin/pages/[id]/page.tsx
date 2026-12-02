"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";

import { FieldForm } from "@/components/admin/field-form";
import { buildPatch, patchIsEmpty, toFormValues, type FormValues } from "@/lib/content-form";
import { SECTION_SCHEMAS, type FieldDef } from "@/lib/content-schema";
import type { EditorBlock, EditorData } from "@/lib/page-editor";

interface Toast {
  message: string;
  type: "success" | "error";
}

type BlockForm = { initial: FormValues; values: FormValues; resetKeys: Set<string>; isVisible: boolean };
type AdvancedForm = { variant: string; content: string; settings: string; spacing: string; background: string; alignment: string };

const SECTION_TYPES = [
  "hero",
  "video_scroll_hero",
  "video",
  "rich_text",
  "image_text",
  "heritage_story",
  "text_marquee",
  "gallery_grid",
  "gallery_masonry",
  "image_carousel",
  "neighborhood_archive",
  "member_grid",
  "event_list",
  "announcement_list",
  "cta",
  "newsletter_signup",
  "contact_form",
];

const inputClass = "w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500";
const primaryButton = "px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50";

function fieldsFor(block: EditorBlock): readonly FieldDef[] {
  if (!block.schemaId) return [];
  const all = SECTION_SCHEMAS[block.schemaId].fields as readonly FieldDef[];
  if (!block.fieldKeys) return all;
  return block.fieldKeys.map((key) => all.find((field) => field.key === key)).filter((field): field is FieldDef => Boolean(field));
}

function pretty(value: unknown) {
  return JSON.stringify(value ?? {}, null, 2);
}

async function errorMessage(res: Response, fallback: string) {
  try {
    const data = await res.json();
    return typeof data?.error === "string" ? data.error : fallback;
  } catch {
    return fallback;
  }
}

export default function PageEditorPage() {
  const { id } = useParams<{ id: string }>();

  const [data, setData] = useState<EditorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  // Page details
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [seoImage, setSeoImage] = useState("");
  const [status, setStatus] = useState("DRAFT");

  // Blocks
  const [openBlock, setOpenBlock] = useState<string | null>(null);
  const [forms, setForms] = useState<Record<string, BlockForm>>({});
  const [advanced, setAdvanced] = useState<Record<string, AdvancedForm>>({});
  const [savingBlock, setSavingBlock] = useState<string | null>(null);
  const [showAddDropdown, setShowAddDropdown] = useState(false);
  const [addingSection, setAddingSection] = useState(false);

  const showToast = useCallback((message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  /**
   * Loads the editor data. `details` also refreshes the page details form. `savedBlock` drops the
   * pending edits of the block that was just saved; edits typed into other blocks are kept.
   */
  const fetchPage = useCallback(async (options: { details?: boolean; savedBlock?: string } = {}) => {
    try {
      const res = await fetch(`/api/admin/pages/${id}/editor`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch page");
      const next: EditorData = await res.json();
      setData(next);
      if (options.details) {
        setTitle(next.page.title);
        setSlug(next.page.slug);
        setSeoTitle(next.page.seoTitle || "");
        setSeoDescription(next.page.seoDescription || "");
        setSeoImage(next.page.seoImage || "");
        setStatus(next.page.status);
      }
      const saved = options.savedBlock;
      if (saved) {
        setForms((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== saved)));
        setAdvanced({});
      }
    } catch {
      showToast("Failed to load page", "error");
    } finally {
      setLoading(false);
    }
  }, [id, showToast]);

  useEffect(() => {
    fetchPage({ details: true });
  }, [fetchPage]);

  const blockFields = useMemo(() => {
    const map: Record<string, readonly FieldDef[]> = {};
    for (const block of data?.blocks ?? []) map[block.blockId] = fieldsFor(block);
    return map;
  }, [data]);

  function formFor(block: EditorBlock): BlockForm {
    const existing = forms[block.blockId];
    if (existing) return existing;
    const initial = toFormValues(blockFields[block.blockId] ?? [], block.content, block.settings);
    return { initial, values: initial, resetKeys: new Set(), isVisible: block.isVisible };
  }

  function advancedFor(block: EditorBlock): AdvancedForm {
    return (
      advanced[block.blockId] ?? {
        variant: block.variant,
        content: pretty(block.content),
        settings: pretty(block.settings),
        spacing: block.spacing ? JSON.stringify(block.spacing) : "",
        background: block.background ? JSON.stringify(block.background) : "",
        alignment: block.alignment || "left",
      }
    );
  }

  function updateForm(block: EditorBlock, change: (form: BlockForm) => BlockForm) {
    setForms((prev) => ({ ...prev, [block.blockId]: change(prev[block.blockId] ?? formFor(block)) }));
  }

  function hasChanges(block: EditorBlock) {
    const form = forms[block.blockId];
    if (!form) return false;
    if (form.isVisible !== block.isVisible) return true;
    return !patchIsEmpty(buildPatch(blockFields[block.blockId] ?? [], form.initial, form.values, form.resetKeys));
  }

  async function handleSaveMeta() {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/pages/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, slug, seoTitle: seoTitle || null, seoDescription: seoDescription || null, seoImage: seoImage || null, status }),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Failed to save page"));
      showToast("Page saved. The site is updated.", "success");
      fetchPage({ details: true });
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : "Failed to save page", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveBlock(block: EditorBlock) {
    if (!data) return;
    const form = formFor(block);
    const patch = buildPatch(blockFields[block.blockId] ?? [], form.initial, form.values, form.resetKeys);
    setSavingBlock(block.blockId);
    try {
      const res =
        data.mode === "merged"
          ? await fetch(`/api/admin/pages/${id}/editor`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ blockId: block.blockId, patch }),
            })
          : await fetch(`/api/admin/pages/${id}/sections/${block.sectionId}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...(patchIsEmpty(patch) ? {} : { patch }), isVisible: form.isVisible }),
            });
      if (!res.ok) throw new Error(await errorMessage(res, "Failed to save"));
      showToast("Saved. The site is updated.", "success");
      await fetchPage({ savedBlock: block.blockId });
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : "Failed to save", "error");
    } finally {
      setSavingBlock(null);
    }
  }

  async function handleSaveAdvanced(block: EditorBlock) {
    if (!block.sectionId || !block.storedOnPageId) return;
    const edit = advancedFor(block);
    let content: unknown;
    let settings: unknown;
    try {
      content = JSON.parse(edit.content);
    } catch {
      showToast("The content is not valid JSON", "error");
      return;
    }
    try {
      settings = JSON.parse(edit.settings);
    } catch {
      showToast("The settings are not valid JSON", "error");
      return;
    }
    setSavingBlock(block.blockId);
    try {
      const res = await fetch(`/api/admin/pages/${block.storedOnPageId}/sections/${block.sectionId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variant: edit.variant,
          rawContent: content,
          rawSettings: settings,
          ...(data?.mode === "sections" ? { spacing: edit.spacing || null, background: edit.background || null, alignment: edit.alignment || null } : {}),
        }),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Failed to save"));
      showToast("Saved. The site is updated.", "success");
      // Raw JSON may have changed fields shown in other blocks: start every form from the stored data again.
      setForms({});
      await fetchPage({ savedBlock: block.blockId });
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : "Failed to save", "error");
    } finally {
      setSavingBlock(null);
    }
  }

  async function handleDeleteSection(block: EditorBlock) {
    if (!window.confirm(`Delete the "${block.label}" block? This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/admin/pages/${id}/sections/${block.sectionId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      showToast("Block deleted", "success");
      if (openBlock === block.blockId) setOpenBlock(null);
      fetchPage();
    } catch {
      showToast("Failed to delete the block", "error");
    }
  }

  async function handleAddSection(type: string) {
    setAddingSection(true);
    setShowAddDropdown(false);
    try {
      const res = await fetch(`/api/admin/pages/${id}/sections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, variant: "default", content: {}, settings: {} }),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Failed to add the block"));
      showToast("Block added", "success");
      fetchPage();
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : "Failed to add the block", "error");
    } finally {
      setAddingSection(false);
    }
  }

  async function handleReorder(index: number, direction: "up" | "down") {
    if (!data) return;
    const blocks = [...data.blocks];
    const swapIndex = direction === "up" ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= blocks.length) return;
    [blocks[index], blocks[swapIndex]] = [blocks[swapIndex], blocks[index]];
    setData({ ...data, blocks });
    try {
      const res = await fetch(`/api/admin/pages/${id}/sections/reorder`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderedIds: blocks.map((block) => block.sectionId) }),
      });
      if (!res.ok) throw new Error("Failed to reorder");
    } catch {
      showToast("Failed to reorder the blocks", "error");
      fetchPage();
    }
  }

  if (loading) return <div className="text-sm text-gray-500 py-8 text-center">Loading...</div>;
  if (!data) return <div className="text-sm text-red-500 py-8 text-center">Page not found.</div>;

  const merged = data.mode === "merged";

  return (
    <div>
      {toast && (
        <div
          role="status"
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-md shadow-lg text-sm font-medium ${
            toast.type === "success" ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"
          }`}
        >
          {toast.message}
        </div>
      )}

      <Link href="/admin/pages" className="text-sm text-blue-600 hover:text-blue-800 hover:underline mb-4 inline-block">
        &larr; Back to Pages
      </Link>

      {/* Page details */}
      <div className="bg-white border border-gray-200 rounded-lg p-6 mb-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-gray-900">Edit Page</h1>
          <div className="flex items-center gap-3 text-sm">
            <span className="font-mono text-xs text-gray-500" dir="ltr">
              {data.publicPath}
            </span>
            <a href={data.publicPath} target="_blank" rel="noreferrer" className="rounded border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50">
              View page
            </a>
          </div>
        </div>

        {data.notices.map((notice, index) => (
          <div key={index} className={`mb-4 rounded-md border px-4 py-3 text-sm ${notice.tone === "warning" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-blue-200 bg-blue-50 text-blue-900"}`}>
            {notice.text}{" "}
            {notice.link ? (
              <Link href={notice.link.href} className="font-medium underline">
                {notice.link.label}
              </Link>
            ) : null}
          </div>
        ))}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="page-title" className="block text-sm font-medium text-gray-700 mb-1">Title</label>
            <input id="page-title" type="text" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="page-slug" className="block text-sm font-medium text-gray-700 mb-1">Slug (the page address)</label>
            <input id="page-slug" type="text" dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="page-seo-title" className="block text-sm font-medium text-gray-700 mb-1">SEO title (browser tab and search results)</label>
            <input id="page-seo-title" type="text" dir="auto" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="page-status" className="block text-sm font-medium text-gray-700 mb-1">Status</label>
            <select id="page-status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
              <option value="DRAFT">DRAFT</option>
              <option value="PUBLISHED">PUBLISHED</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="page-seo-description" className="block text-sm font-medium text-gray-700 mb-1">SEO description (search results and link previews)</label>
            <textarea id="page-seo-description" dir="auto" rows={2} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} className={inputClass} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="page-seo-image" className="block text-sm font-medium text-gray-700 mb-1">SEO image address (link previews)</label>
            <input id="page-seo-image" type="text" dir="ltr" value={seoImage} onChange={(e) => setSeoImage(e.target.value)} placeholder="https://..." className={inputClass} />
            <p className="mt-1 text-xs text-gray-500">To use an uploaded image: Media, then Copy URL.</p>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button onClick={handleSaveMeta} disabled={saving} className={primaryButton}>
            {saving ? "Saving..." : "Save page"}
          </button>
        </div>
      </div>

      {/* Blocks */}
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900">{merged ? "What this page shows" : `Blocks (${data.blocks.length})`}</h2>
          {!merged && (
            <div className="relative">
              <button onClick={() => setShowAddDropdown(!showAddDropdown)} disabled={addingSection} className={primaryButton}>
                {addingSection ? "Adding..." : "Add block"}
              </button>
              {showAddDropdown && (
                <div className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-lg shadow-lg z-20 max-h-80 overflow-y-auto">
                  {SECTION_TYPES.map((type) => (
                    <button key={type} onClick={() => handleAddSection(type)} className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 border-b border-gray-100 last:border-0">
                      {type.replace(/_/g, " ")}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {data.blocks.length === 0 ? (
          <div className="text-sm text-gray-500 py-8 text-center">This page has no blocks yet. Press &quot;Add block&quot; to start.</div>
        ) : (
          <div className="space-y-2">
            {data.blocks.map((block, index) => {
              const isOpen = openBlock === block.blockId;
              const form = formFor(block);
              const fields = blockFields[block.blockId] ?? [];
              const defaults = toFormValues(fields, {}, {});
              const edit = advancedFor(block);
              const dirty = hasChanges(block);
              const busy = savingBlock === block.blockId;

              return (
                <div key={block.blockId} className="border border-gray-200 rounded-lg overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-gray-50">
                    {!merged && (
                      <div className="flex flex-col gap-0.5">
                        <button onClick={() => handleReorder(index, "up")} disabled={index === 0} className="text-gray-400 hover:text-gray-700 disabled:opacity-30 text-xs leading-none" title="Move up" aria-label="Move block up">
                          &#9650;
                        </button>
                        <button onClick={() => handleReorder(index, "down")} disabled={index === data.blocks.length - 1} className="text-gray-400 hover:text-gray-700 disabled:opacity-30 text-xs leading-none" title="Move down" aria-label="Move block down">
                          &#9660;
                        </button>
                      </div>
                    )}
                    <button type="button" onClick={() => setOpenBlock(isOpen ? null : block.blockId)} className="text-left text-sm font-semibold text-gray-900 hover:text-blue-700">
                      {block.label}
                    </button>
                    {!merged && <span className="px-2 py-0.5 rounded-full text-xs bg-gray-200 text-gray-700">{block.type.replace(/_/g, " ")}</span>}
                    {!merged && <span className={`text-xs ${block.isVisible ? "text-green-600" : "text-gray-400"}`}>{block.isVisible ? "Visible" : "Hidden"}</span>}
                    {block.storedIn ? <span className="text-xs text-gray-500">Stored in the page &quot;{block.storedIn}&quot;</span> : null}
                    {dirty ? <span className="text-xs font-medium text-amber-700">Not saved</span> : null}
                    <div className="flex-1" />
                    <button onClick={() => setOpenBlock(isOpen ? null : block.blockId)} className="text-xs font-medium text-blue-600 hover:text-blue-800">
                      {isOpen ? "Close" : "Edit"}
                    </button>
                    {!merged && (
                      <button onClick={() => handleDeleteSection(block)} className="text-xs font-medium text-red-600 hover:text-red-800">
                        Delete
                      </button>
                    )}
                  </div>

                  {isOpen && (
                    <div className="px-4 py-4 border-t border-gray-200 space-y-5">
                      <p className="rounded bg-gray-50 px-3 py-2 text-xs text-gray-600">
                        <span className="font-semibold">Appears on the page as:</span> {block.appearsAs}
                      </p>
                      {block.related ? (
                        <p className="text-xs">
                          <Link href={block.related.href} className="text-blue-600 underline hover:text-blue-800">
                            {block.related.label}
                          </Link>
                        </p>
                      ) : null}
                      {!block.sectionId && merged ? <p className="text-xs text-gray-500">These are the built-in texts. They are stored the first time you press Save.</p> : null}

                      {fields.length > 0 ? (
                        <FieldForm
                          fields={fields}
                          values={form.values}
                          defaults={defaults}
                          resetKeys={form.resetKeys}
                          idPrefix={`b-${block.blockId}`}
                          onChange={(key, value) =>
                            updateForm(block, (current) => {
                              const resetKeys = new Set(current.resetKeys);
                              resetKeys.delete(key);
                              return { ...current, values: { ...current.values, [key]: value }, resetKeys };
                            })
                          }
                          onReset={(key) =>
                            updateForm(block, (current) => {
                              const resetKeys = new Set(current.resetKeys);
                              resetKeys.add(key);
                              return { ...current, values: { ...current.values, [key]: defaults[key] }, resetKeys };
                            })
                          }
                        />
                      ) : (
                        <p className="text-sm text-gray-500">This block has no text fields of its own.</p>
                      )}

                      {!merged && (
                        <div className="flex items-center gap-2">
                          <input type="checkbox" id={`visible-${block.blockId}`} checked={form.isVisible} onChange={(e) => updateForm(block, (current) => ({ ...current, isVisible: e.target.checked }))} className="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                          <label htmlFor={`visible-${block.blockId}`} className="text-sm font-medium text-gray-700">
                            Show this block on the site
                          </label>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-3">
                        <a href={data.publicPath} target="_blank" rel="noreferrer" className="text-sm text-blue-600 underline hover:text-blue-800">
                          View page
                        </a>
                        <button onClick={() => handleSaveBlock(block)} disabled={busy || !dirty} className={primaryButton}>
                          {busy ? "Saving..." : "Save"}
                        </button>
                      </div>

                      {block.sectionId ? (
                        <details className="rounded border border-gray-200">
                          <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-gray-500">Advanced (JSON)</summary>
                          <div className="space-y-4 border-t border-gray-200 p-3">
                            <p className="text-xs text-gray-500">For technical use. This replaces the stored data of the whole section, including fields shown in other blocks.</p>
                            <div>
                              <label htmlFor={`adv-variant-${block.blockId}`} className="block text-xs font-medium text-gray-700 mb-1">Variant (the look of the block)</label>
                              <input id={`adv-variant-${block.blockId}`} type="text" value={edit.variant} onChange={(e) => setAdvanced((prev) => ({ ...prev, [block.blockId]: { ...edit, variant: e.target.value } }))} className={inputClass} />
                            </div>
                            <div>
                              <label htmlFor={`adv-content-${block.blockId}`} className="block text-xs font-medium text-gray-700 mb-1">Content (JSON)</label>
                              <textarea id={`adv-content-${block.blockId}`} dir="ltr" rows={8} value={edit.content} onChange={(e) => setAdvanced((prev) => ({ ...prev, [block.blockId]: { ...edit, content: e.target.value } }))} className={`${inputClass} font-mono`} />
                            </div>
                            <div>
                              <label htmlFor={`adv-settings-${block.blockId}`} className="block text-xs font-medium text-gray-700 mb-1">Settings (JSON)</label>
                              <textarea id={`adv-settings-${block.blockId}`} dir="ltr" rows={4} value={edit.settings} onChange={(e) => setAdvanced((prev) => ({ ...prev, [block.blockId]: { ...edit, settings: e.target.value } }))} className={`${inputClass} font-mono`} />
                            </div>
                            {!merged && (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                  <label htmlFor={`adv-spacing-${block.blockId}`} className="block text-xs font-medium text-gray-700 mb-1">Spacing (JSON)</label>
                                  <input id={`adv-spacing-${block.blockId}`} dir="ltr" type="text" value={edit.spacing} onChange={(e) => setAdvanced((prev) => ({ ...prev, [block.blockId]: { ...edit, spacing: e.target.value } }))} className={inputClass} />
                                </div>
                                <div>
                                  <label htmlFor={`adv-background-${block.blockId}`} className="block text-xs font-medium text-gray-700 mb-1">Background (JSON)</label>
                                  <input id={`adv-background-${block.blockId}`} dir="ltr" type="text" value={edit.background} onChange={(e) => setAdvanced((prev) => ({ ...prev, [block.blockId]: { ...edit, background: e.target.value } }))} className={inputClass} />
                                </div>
                                <div>
                                  <label htmlFor={`adv-alignment-${block.blockId}`} className="block text-xs font-medium text-gray-700 mb-1">Alignment</label>
                                  <select id={`adv-alignment-${block.blockId}`} value={edit.alignment} onChange={(e) => setAdvanced((prev) => ({ ...prev, [block.blockId]: { ...edit, alignment: e.target.value } }))} className={inputClass}>
                                    <option value="left">left</option>
                                    <option value="center">center</option>
                                    <option value="right">right</option>
                                  </select>
                                </div>
                              </div>
                            )}
                            <div className="flex justify-end">
                              <button onClick={() => handleSaveAdvanced(block)} disabled={busy} className="px-3 py-1.5 rounded text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                                {busy ? "Saving..." : "Save JSON"}
                              </button>
                            </div>
                          </div>
                        </details>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
