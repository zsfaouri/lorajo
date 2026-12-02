import { ApiError } from "@/lib/api-helpers";
import { MAX_IMPORT_ROWS, parseCsv, parseInviteeTable, sheetCsvUrl, sheetGidFromUrl, sheetIdFromUrl, type ParseOptions, type ParseResult, type ParsedRow, type RowProblem } from "@/lib/invite-csv";
import { fetchPublicSheetCsv } from "@/lib/invite-sheet-fetch";

/**
 * Google Sheets with several tabs. Tab names come from the Sheets API v4
 * (service account that the sheet is shared with, or GOOGLE_API_KEY for a
 * sheet shared as "anyone with the link"). Without any credentials the code
 * falls back to the single tab named in the link (its gid) via the public CSV
 * export, exactly like the reference does.
 */
export const MAX_TABS = 30;

export type TabTable = { name: string; gid: string; table: string[][] };

export type SheetsDeps = {
  /** Returns the tab list, or null when no Google credentials are configured. */
  listTabs(sheetId: string): Promise<{ title: string; gid: string }[] | null>;
  /** Cell values for the given tab titles. */
  values(sheetId: string, titles: string[]): Promise<Record<string, string[][]>>;
  /** Public CSV export of one tab (fallback). */
  csv(url: string): Promise<string | null>;
};

const A1_COLUMNS = "A:Z";

function quoteTitle(title: string) {
  return `'${title.replace(/'/g, "''")}'`;
}

async function googleClient() {
  const clientEmail = process.env.GOOGLE_DRIVE_CLIENT_EMAIL;
  const privateKey = process.env.GOOGLE_DRIVE_PRIVATE_KEY;
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!(clientEmail && privateKey) && !apiKey) return null;
  const { google } = await import("googleapis");
  if (clientEmail && privateKey) {
    const auth = new google.auth.JWT({ email: clientEmail, key: privateKey.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
    return google.sheets({ version: "v4", auth });
  }
  return google.sheets({ version: "v4", auth: apiKey });
}

export const defaultSheetsDeps: SheetsDeps = {
  async listTabs(sheetId) {
    const client = await googleClient();
    if (!client) return null;
    const res = await client.spreadsheets.get({ spreadsheetId: sheetId, fields: "sheets.properties(sheetId,title,sheetType)" });
    return (res.data.sheets ?? []).flatMap((s) => {
      const p = s.properties;
      if (!p || p.title == null || p.sheetId == null) return [];
      if (p.sheetType && p.sheetType !== "GRID") return [];
      return [{ title: p.title, gid: String(p.sheetId) }];
    });
  },
  async values(sheetId, titles) {
    const client = await googleClient();
    if (!client) throw new Error("no credentials");
    const res = await client.spreadsheets.values.batchGet({
      spreadsheetId: sheetId,
      ranges: titles.map((t) => `${quoteTitle(t)}!${A1_COLUMNS}`),
      valueRenderOption: "FORMATTED_VALUE",
    });
    const out: Record<string, string[][]> = {};
    (res.data.valueRanges ?? []).forEach((vr, i) => {
      out[titles[i]] = (vr.values ?? []).slice(0, MAX_IMPORT_ROWS + 1).map((row) => row.map((c) => String(c ?? "")));
    });
    return out;
  },
  async csv(url) {
    return fetchPublicSheetCsv(url);
  },
};

const READ_ERROR =
  "Could not read that sheet. Share it with the service account email or as 'Anyone with the link can view', and make sure the Google Sheets API is enabled.";

export type DetectedTab = {
  name: string;
  gid: string;
  rowCount: number;
  contactCount: number;
  preview: { name: string; phone: string | null }[];
};

export type Detection = { sheetId: string; mode: "api" | "single"; tabs: DetectedTab[]; headers: string[] };

function summarize(name: string, gid: string, table: string[][]): DetectedTab {
  const parsed = parseInviteeTable(table, {});
  return {
    name,
    gid,
    rowCount: table.slice(1).filter((r) => r.some((c) => c.trim() !== "")).length,
    contactCount: parsed.rows.length,
    preview: parsed.rows.slice(0, 5).map((r) => ({ name: r.name, phone: r.phone })),
  };
}

/** Loads the tables for the named tabs (or all tabs when `only` is undefined). */
export async function loadTabTables(url: string, only: string[] | undefined, deps: SheetsDeps = defaultSheetsDeps): Promise<{ sheetId: string; mode: "api" | "single"; tabs: TabTable[] }> {
  const sheetId = sheetIdFromUrl(url);
  if (!sheetId) throw new ApiError(400, "That is not a Google Sheets link");

  let list: { title: string; gid: string }[] | null;
  try {
    list = await deps.listTabs(sheetId);
  } catch {
    throw new ApiError(400, READ_ERROR);
  }

  if (list) {
    if (list.length === 0) throw new ApiError(400, "That spreadsheet has no tabs");
    if (list.length > MAX_TABS) throw new ApiError(400, `That spreadsheet has more than ${MAX_TABS} tabs`);
    const wanted = only ? list.filter((t) => only.includes(t.title)) : list;
    if (only) {
      const missing = only.filter((n) => !list!.some((t) => t.title === n));
      if (missing.length) throw new ApiError(400, "A selected tab was not found. Detect the tabs again.");
    }
    if (wanted.length === 0) return { sheetId, mode: "api", tabs: [] };
    let values: Record<string, string[][]>;
    try {
      values = await deps.values(sheetId, wanted.map((t) => t.title));
    } catch {
      throw new ApiError(400, READ_ERROR);
    }
    return { sheetId, mode: "api", tabs: wanted.map((t) => ({ name: t.title, gid: t.gid, table: values[t.title] ?? [] })) };
  }

  // No credentials: only the tab named in the link can be read.
  const csvUrl = sheetCsvUrl(url);
  const gid = sheetGidFromUrl(url) ?? "0";
  const text = csvUrl ? await deps.csv(csvUrl) : null;
  if (text === null) throw new ApiError(400, READ_ERROR);
  const name = sheetGidFromUrl(url) ? `gid ${gid}` : "Sheet 1";
  if (only && !only.includes(name)) throw new ApiError(400, "A selected tab was not found. Detect the tabs again.");
  return { sheetId, mode: "single", tabs: [{ name, gid, table: parseCsv(text) }] };
}

export async function detectTabs(url: string, deps: SheetsDeps = defaultSheetsDeps): Promise<Detection> {
  const { sheetId, mode, tabs } = await loadTabTables(url, undefined, deps);
  const headers = new Map<string, string>();
  for (const t of tabs) for (const h of t.table[0] ?? []) if (h.trim() && !headers.has(h.trim().toLowerCase())) headers.set(h.trim().toLowerCase(), h.trim());
  return { sheetId, mode, tabs: tabs.map((t) => summarize(t.name, t.gid, t.table)), headers: [...headers.values()].slice(0, 40) };
}

/** Parses several tabs into one result. A phone or email that appears in an earlier tab is skipped. */
export function parseTabs(tabs: TabTable[], options: ParseOptions = {}): ParseResult {
  const merged: ParseResult = { rows: [], invalid: [], skipped: [], headerError: null, columnsGuessed: false };
  const seenPhones = new Set<string>();
  const seenEmails = new Set<string>();
  const errors: string[] = [];
  for (const tab of tabs) {
    const r = parseInviteeTable(tab.table, options);
    if (r.headerError) {
      errors.push(`${tab.name}: ${r.headerError}`);
      continue;
    }
    if (r.columnsGuessed) merged.columnsGuessed = true;
    const tag = (p: RowProblem) => ({ ...p, name: p.name ? `${p.name} (${tab.name})` : tab.name });
    merged.invalid.push(...r.invalid.map(tag));
    merged.skipped.push(...r.skipped.map(tag));
    for (const row of r.rows) {
      const dupPhone = row.phone !== null && seenPhones.has(row.phone);
      const dupEmail = !row.phone && row.email !== null && seenEmails.has(row.email);
      if (dupPhone || dupEmail) {
        merged.skipped.push({ line: row.line, name: `${row.name} (${tab.name})`, reason: dupPhone ? "Duplicate phone in another tab" : "Duplicate email in another tab" });
        continue;
      }
      if (row.phone) seenPhones.add(row.phone);
      if (row.email) seenEmails.add(row.email);
      merged.rows.push({ ...row, sourceTab: tab.name } satisfies ParsedRow);
    }
  }
  if (merged.rows.length === 0 && errors.length) merged.headerError = errors.join(" ");
  return merged;
}
