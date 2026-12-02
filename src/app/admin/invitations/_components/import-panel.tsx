"use client";

import { useState } from "react";

import { api, inputClass, primaryBtn, secondaryBtn, type Language } from "./shared";

type Preview = {
  headerError: string | null;
  columnsGuessed: boolean;
  toAdd: number;
  skippedCount: number;
  invalidCount: number;
  sample: { line: number; name: string; phone: string | null; email: string | null; language: Language; sourceTab: string }[];
  skipped: { line: number; name: string; reason: string }[];
  invalid: { line: number; name: string; reason: string }[];
  csv?: string;
  committed: boolean;
  added: number;
};

type Tab = { name: string; gid: string; rowCount: number; contactCount: number; preview: { name: string; phone: string | null }[] };
type Detection = { sheetId: string; mode: "api" | "single"; tabs: Tab[]; headers: string[] };

export function ImportPanel({ eventId, onDone, notify }: { eventId: string; onDone: () => void; notify: (m: string) => void }) {
  const [source, setSource] = useState<"csv" | "sheet">("csv");
  const [csv, setCsv] = useState("");
  const [sheetUrl, setSheetUrl] = useState("");
  const [detection, setDetection] = useState<Detection | null>(null);
  // No tab is checked by default: the admin must tick the exact tabs to import.
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [defaultLanguage, setDefaultLanguage] = useState<"AUTO" | Language>("AUTO");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  async function detect() {
    setBusy(true);
    setPreview(null);
    setDetection(null);
    setChecked(new Set());
    try {
      setDetection(await api<Detection>("/api/admin/invitations/sheets/detect", { method: "POST", body: JSON.stringify({ sheetUrl }) }));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not detect the tabs");
    } finally {
      setBusy(false);
    }
  }

  async function run(commit: boolean) {
    setBusy(true);
    try {
      const payload = source === "csv" ? { csv } : { sheetUrl, tabs: Array.from(checked) };
      const res = await api<Preview>(`/api/admin/invitations/events/${eventId}/import`, {
        method: "POST",
        body: JSON.stringify({ ...payload, commit, defaultLanguage }),
      });
      if (commit) {
        notify(`Imported ${res.added} people. Skipped ${res.skippedCount}, invalid ${res.invalidCount}.`);
        setPreview(null);
        setCsv("");
        setSheetUrl("");
        setDetection(null);
        setChecked(new Set());
        onDone();
      } else {
        setPreview(res);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  function toggle(name: string) {
    setPreview(null);
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  const canPreview = source === "csv" ? csv.trim().length > 0 : checked.size > 0;

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <h2 className="text-lg font-semibold text-gray-900 mb-1">Import guests</h2>
      <p className="text-sm text-gray-500 mb-3">
        First row must be a header. Accepted columns: Name, Phone (or Mobile, WhatsApp), Email, Language. Arabic headers work too: الاسم، رقم الهاتف، الجوال، واتساب، البريد. If the header is not recognised the name and phone columns are guessed and the preview says so.
      </p>

      <div className="flex gap-2 mb-3">
        {(["csv", "sheet"] as const).map((s) => (
          <button
            key={s}
            onClick={() => {
              setSource(s);
              setPreview(null);
            }}
            className={`px-3 py-1.5 rounded text-sm font-medium ${source === s ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
          >
            {s === "csv" ? "Paste CSV" : "Google Sheet"}
          </button>
        ))}
      </div>

      {source === "csv" ? (
        <textarea
          className={`${inputClass} font-mono h-36`}
          placeholder={"Name,Phone,Email\nAhmad Khalil,0791234567,ahmad@example.com"}
          value={csv}
          onChange={(e) => {
            setCsv(e.target.value);
            setPreview(null);
          }}
        />
      ) : (
        <div>
          <div className="flex flex-wrap gap-2">
            <input
              className={`${inputClass} flex-1 min-w-64`}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              value={sheetUrl}
              onChange={(e) => {
                setSheetUrl(e.target.value);
                setDetection(null);
                setChecked(new Set());
                setPreview(null);
              }}
            />
            <button onClick={detect} disabled={busy || !sheetUrl.trim()} className={secondaryBtn}>
              {busy && !detection ? "Detecting..." : "Detect tabs"}
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Share the sheet with the service account email, or as &quot;Anyone with the link can view&quot;. Nothing is changed in your sheet.
          </p>

          {detection && (
            <div className="mt-3 border border-gray-100 rounded">
              {detection.mode === "single" && (
                <p className="text-xs text-amber-800 bg-amber-50 px-3 py-2">
                  Google credentials are not configured on the server, so only the tab named in the link can be read. Paste the link of each tab (with its gid) to import several tabs one by one.
                </p>
              )}
              <p className="text-sm text-gray-700 px-3 py-2">Tick the tabs to import. Nothing is selected by default.</p>
              <ul className="divide-y divide-gray-100">
                {detection.tabs.map((t) => (
                  <li key={t.name} className="px-3 py-2 text-sm">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input type="checkbox" className="mt-1" checked={checked.has(t.name)} onChange={() => toggle(t.name)} />
                      <span className="flex-1">
                        <span className="font-medium text-gray-900">{t.name}</span>
                        <span className="ml-2 text-xs text-gray-500">
                          {t.rowCount} rows, {t.contactCount} contacts with a phone or email
                        </span>
                        {t.preview.length > 0 && (
                          <span className="block text-xs text-gray-500 mt-0.5">{t.preview.map((p) => `${p.name}${p.phone ? ` (${p.phone})` : ""}`).join(", ")}</span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mt-3">
        <label className="text-sm text-gray-700">
          Language when not in the file:{" "}
          <select className="border border-gray-300 rounded px-2 py-1 text-sm" value={defaultLanguage} onChange={(e) => setDefaultLanguage(e.target.value as "AUTO" | Language)}>
            <option value="AUTO">Detect from name</option>
            <option value="EN">English</option>
            <option value="AR">Arabic</option>
          </select>
        </label>
        <button onClick={() => run(false)} disabled={busy || !canPreview} className={secondaryBtn}>
          {busy && detection ? "Working..." : source === "sheet" ? `Preview checked tabs (${checked.size})` : "Preview"}
        </button>
      </div>

      {preview && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          {preview.headerError ? (
            <p className="text-sm text-red-700">{preview.headerError}</p>
          ) : (
            <>
              {preview.columnsGuessed && <p className="text-sm text-amber-800 bg-amber-50 rounded px-3 py-2 mb-3">The header row was not recognised. The name and phone columns were guessed from the data. Check the preview before importing.</p>}
              <p className="text-sm text-gray-800 mb-3">
                <strong>{preview.toAdd}</strong> will be added, <strong>{preview.skippedCount}</strong> skipped, <strong>{preview.invalidCount}</strong> invalid.
              </p>
              {preview.sample.length > 0 && (
                <div className="overflow-x-auto mb-3">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-gray-50 text-left">
                        <th className="px-2 py-1">Line</th>
                        <th className="px-2 py-1">Name</th>
                        <th className="px-2 py-1">Phone</th>
                        <th className="px-2 py-1">Email</th>
                        <th className="px-2 py-1">Lang</th>
                        {source === "sheet" && <th className="px-2 py-1">Tab</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sample.map((r, idx) => (
                        <tr key={`${r.sourceTab}-${r.line}-${idx}`} className="border-t border-gray-100">
                          <td className="px-2 py-1">{r.line}</td>
                          <td className="px-2 py-1">{r.name}</td>
                          <td className="px-2 py-1">{r.phone ?? ""}</td>
                          <td className="px-2 py-1">{r.email ?? ""}</td>
                          <td className="px-2 py-1">{r.language}</td>
                          {source === "sheet" && <td className="px-2 py-1">{r.sourceTab}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.toAdd > preview.sample.length && <p className="text-xs text-gray-500 mt-1">Showing the first {preview.sample.length} rows.</p>}
                </div>
              )}
              {preview.skipped.length + preview.invalid.length > 0 && (
                <ul className="text-xs text-gray-600 mb-3 space-y-0.5 max-h-40 overflow-auto">
                  {preview.skipped.map((r, i) => (
                    <li key={`s${i}`}>Line {r.line} skipped ({r.name}): {r.reason}</li>
                  ))}
                  {preview.invalid.map((r, i) => (
                    <li key={`i${i}`} className="text-red-700">Line {r.line} invalid{r.name ? ` (${r.name})` : ""}: {r.reason}</li>
                  ))}
                </ul>
              )}
              <button onClick={() => run(true)} disabled={busy || preview.toAdd === 0} className={primaryBtn}>
                {busy ? "Importing..." : `Confirm import (${preview.toAdd})`}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
