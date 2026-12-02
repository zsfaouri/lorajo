"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

type Lang = "en" | "ar";

type Item = {
  key: string;
  group: string;
  label: string;
  multiline: boolean;
  help: string | null;
  enOnly: boolean;
  defaults: Record<Lang, string>;
  values: Record<Lang, string | null>;
};

type Payload = { groups: string[]; items: Item[] };
/** Pending changes: a string is a new value, null is "reset to default". */
type Edits = Record<string, string | null>;

const inputClass = "w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500";
const editKey = (key: string, lang: Lang) => `${key}|${lang}`;

function currentValue(item: Item, lang: Lang, edits: Edits) {
  const edit = edits[editKey(item.key, lang)];
  if (typeof edit === "string") return edit;
  if (edit === null) return item.defaults[lang];
  return item.values[lang] ?? item.defaults[lang];
}

function TextInput({ item, lang, edits, onEdit }: { item: Item; lang: Lang; edits: Edits; onEdit: (key: string, lang: Lang, value: string | null) => void }) {
  const id = `st-${item.key}-${lang}`;
  const value = currentValue(item, lang, edits);
  const pending = editKey(item.key, lang) in edits;
  const isDefault = value === item.defaults[lang];
  const stored = item.values[lang] !== null;
  const common = {
    id,
    dir: lang === "ar" ? ("rtl" as const) : ("ltr" as const),
    lang,
    value,
    className: `${inputClass} ${pending ? "border-amber-400 bg-amber-50" : ""}`,
  };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-gray-500">
        {item.enOnly ? "Text" : lang === "en" ? "English" : "Arabic"}
      </label>
      {item.multiline || value.length > 90 ? (
        <textarea {...common} rows={3} onChange={(event) => onEdit(item.key, lang, event.target.value)} />
      ) : (
        <input {...common} type="text" onChange={(event) => onEdit(item.key, lang, event.target.value)} />
      )}
      <p className="mt-1 text-xs text-gray-400">
        {isDefault ? (
          <span>{stored && pending ? "Will go back to the default when you save." : "This is the default."}</span>
        ) : (
          <>
            {value === "" ? <span className="text-amber-700">Empty: nothing is shown on the site. </span> : null}
            <button type="button" className="text-blue-600 underline hover:text-blue-800" onClick={() => onEdit(item.key, lang, null)}>
              Reset to default
            </button>
          </>
        )}
      </p>
    </div>
  );
}

function SiteTextsEditor() {
  const wantedGroup = useSearchParams().get("group");
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [edits, setEdits] = useState<Edits>({});
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set(wantedGroup ? [wantedGroup] : []));
  const [savingGroup, setSavingGroup] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = useCallback((message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/site-texts", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      setData(await res.json());
      setError("");
    } catch {
      setError("The site texts could not be loaded. If this is the first use, the SiteText table may not exist yet: run site-text.sql on the database.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onEdit = useCallback((key: string, lang: Lang, value: string | null) => {
    setEdits((prev) => ({ ...prev, [editKey(key, lang)]: value }));
  }, []);

  const search = query.trim().toLowerCase();
  const visibleByGroup = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of data?.items ?? []) {
      if (search) {
        const haystack = [item.label, item.key, item.defaults.en, item.defaults.ar, item.values.en ?? "", item.values.ar ?? ""].join("\n").toLowerCase();
        if (!haystack.includes(search)) continue;
      }
      map.set(item.group, [...(map.get(item.group) ?? []), item]);
    }
    return map;
  }, [data, search]);

  function pendingFor(group: string) {
    const out: Array<{ key: string; locale: Lang; value: string | null }> = [];
    for (const item of data?.items ?? []) {
      if (item.group !== group) continue;
      for (const lang of ["en", "ar"] as const) {
        const id = editKey(item.key, lang);
        if (!(id in edits)) continue;
        const stored = item.values[lang] ?? item.defaults[lang];
        const next = edits[id];
        if (next === null ? item.values[lang] === null : next === stored) continue;
        out.push({ key: item.key, locale: lang, value: next });
      }
    }
    return out;
  }

  async function saveGroup(group: string) {
    const changes = pendingFor(group);
    if (changes.length === 0) return;
    setSavingGroup(group);
    try {
      const res = await fetch("/api/admin/site-texts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changes }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === "string" ? body.error : "Failed to save");
      }
      setEdits((prev) => {
        const next = { ...prev };
        for (const change of changes) delete next[editKey(change.key, change.locale)];
        return next;
      });
      await load();
      showToast("Saved. The site is updated.", "success");
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : "Failed to save", "error");
    } finally {
      setSavingGroup(null);
    }
  }

  function toggle(group: string) {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  return (
    <div>
      {toast && (
        <div role="status" className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-md shadow-lg text-sm font-medium ${toast.type === "success" ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
          {toast.message}
        </div>
      )}

      <h1 className="text-2xl font-bold text-gray-900">Site texts</h1>
      <p className="mt-1 max-w-3xl text-sm text-gray-600">
        Every shared text of the public site: the header, the footer small print, the Join us form, buttons, hints inside boxes, messages and the page-not-found screen. Change a text, then press Save in its group. The texts of a single page (titles, paragraphs, photos) are in Pages.
      </p>

      <div className="mt-4 max-w-xl">
        <label htmlFor="st-search" className="mb-1 block text-sm font-medium text-gray-700">
          Search
        </label>
        <input id="st-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Type any word you see on the site" className={inputClass} />
      </div>

      {error ? <p className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {!data && !error ? <p className="mt-6 text-sm text-gray-500">Loading...</p> : null}

      <div className="mt-6 space-y-3">
        {(data?.groups ?? []).map((group) => {
          const items = visibleByGroup.get(group) ?? [];
          if (search && items.length === 0) return null;
          const open = Boolean(search) || openGroups.has(group);
          const pending = pendingFor(group).length;
          const panelId = `st-group-${group.replace(/\W+/g, "-")}`;
          return (
            <section key={group} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <div className="flex items-center justify-between gap-3 bg-gray-50 px-4 py-3">
                <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => toggle(group)} className="flex-1 text-left text-sm font-semibold text-gray-900">
                  {group} <span className="font-normal text-gray-500">({items.length})</span>
                </button>
                {pending > 0 ? <span className="text-xs font-medium text-amber-700">{pending} not saved</span> : null}
                <button type="button" onClick={() => saveGroup(group)} disabled={pending === 0 || savingGroup === group} className="px-4 py-1.5 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">
                  {savingGroup === group ? "Saving..." : "Save"}
                </button>
              </div>
              {open ? (
                <div id={panelId} className="divide-y divide-gray-100">
                  {items.map((item) => (
                    <div key={item.key} className="px-4 py-4">
                      <p className="text-sm font-medium text-gray-800">{item.label}</p>
                      {item.help ? <p className="mt-0.5 text-xs text-gray-500">{item.help}</p> : null}
                      <div className={`mt-2 grid gap-4 ${item.enOnly ? "" : "md:grid-cols-2"}`}>
                        <TextInput item={item} lang="en" edits={edits} onEdit={onEdit} />
                        {item.enOnly ? null : <TextInput item={item} lang="ar" edits={edits} onEdit={onEdit} />}
                      </div>
                      {item.enOnly ? <p className="mt-1 text-xs text-gray-400">This text is the same in both languages.</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default function SiteTextsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">Loading...</p>}>
      <SiteTextsEditor />
    </Suspense>
  );
}
