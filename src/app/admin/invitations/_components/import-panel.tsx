"use client";

import { useState } from "react";

import { api, inputClass, primaryBtn, secondaryBtn, type Language } from "./shared";

type Preview = {
  headerError: string | null;
  toAdd: number;
  skippedCount: number;
  invalidCount: number;
  sample: { line: number; name: string; phone: string | null; email: string | null; language: Language }[];
  skipped: { line: number; name: string; reason: string }[];
  invalid: { line: number; name: string; reason: string }[];
  csv?: string;
  committed: boolean;
  added: number;
};

export function ImportPanel({ eventId, onDone, notify }: { eventId: string; onDone: () => void; notify: (m: string) => void }) {
  const [source, setSource] = useState<"csv" | "sheet">("csv");
  const [csv, setCsv] = useState("");
  const [sheetUrl, setSheetUrl] = useState("");
  const [defaultLanguage, setDefaultLanguage] = useState<"AUTO" | Language>("AUTO");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fetchedCsv, setFetchedCsv] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(commit: boolean) {
    setBusy(true);
    try {
      // After a sheet preview, confirm with the exact text that was previewed.
      const useFetched = commit && source === "sheet" && fetchedCsv;
      const payload = useFetched || source === "csv" ? { csv: useFetched ? fetchedCsv : csv } : { sheetUrl };
      const res = await api<Preview>(`/api/admin/invitations/events/${eventId}/import`, {
        method: "POST",
        body: JSON.stringify({ ...payload, commit, defaultLanguage }),
      });
      if (commit) {
        notify(`Imported ${res.added} people. Skipped ${res.skippedCount}, invalid ${res.invalidCount}.`);
        setPreview(null);
        setCsv("");
        setSheetUrl("");
        setFetchedCsv(null);
        onDone();
      } else {
        setPreview(res);
        setFetchedCsv(res.csv ?? null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  const canPreview = source === "csv" ? csv.trim().length > 0 : sheetUrl.trim().length > 0;

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <h2 className="text-lg font-semibold text-gray-900 mb-1">Import guests</h2>
      <p className="text-sm text-gray-500 mb-3">
        First row must be a header. Accepted columns: Name, Phone (or Mobile, WhatsApp), Email, Language. Arabic headers work too: الاسم، رقم الهاتف، الجوال، واتساب، البريد.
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
            {s === "csv" ? "Paste CSV" : "Google Sheet link"}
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
          <input
            className={inputClass}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            value={sheetUrl}
            onChange={(e) => {
              setSheetUrl(e.target.value);
              setPreview(null);
            }}
          />
          <p className="text-xs text-gray-500 mt-1">The sheet must be shared as &quot;Anyone with the link can view&quot;. Nothing is changed in your sheet.</p>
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
          {busy ? "Working..." : "Preview"}
        </button>
      </div>

      {preview && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          {preview.headerError ? (
            <p className="text-sm text-red-700">{preview.headerError}</p>
          ) : (
            <>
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
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sample.map((r) => (
                        <tr key={r.line} className="border-t border-gray-100">
                          <td className="px-2 py-1">{r.line}</td>
                          <td className="px-2 py-1">{r.name}</td>
                          <td className="px-2 py-1">{r.phone ?? ""}</td>
                          <td className="px-2 py-1">{r.email ?? ""}</td>
                          <td className="px-2 py-1">{r.language}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.toAdd > preview.sample.length && <p className="text-xs text-gray-500 mt-1">Showing the first {preview.sample.length} rows.</p>}
                </div>
              )}
              {[...preview.skipped.map((r) => ({ ...r, kind: "Skipped" })), ...preview.invalid.map((r) => ({ ...r, kind: "Invalid" }))].length > 0 && (
                <ul className="text-xs text-gray-600 mb-3 space-y-0.5 max-h-40 overflow-auto">
                  {preview.skipped.map((r) => (
                    <li key={`s${r.line}`}>Line {r.line} skipped ({r.name}): {r.reason}</li>
                  ))}
                  {preview.invalid.map((r) => (
                    <li key={`i${r.line}`} className="text-red-700">Line {r.line} invalid{r.name ? ` (${r.name})` : ""}: {r.reason}</li>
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
