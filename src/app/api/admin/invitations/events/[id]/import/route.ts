import { NextRequest } from "next/server";

import { ApiError, logAudit } from "@/lib/api-helpers";
import { idParam, inviteAdmin, readJsonObject, str } from "@/lib/invite-api";
import { parseInviteeCsv, type ParseResult } from "@/lib/invite-csv";
import { fetchPublicSheetCsv } from "@/lib/invite-sheet-fetch";
import { loadTabTables, parseTabs } from "@/lib/invite-sheets";
import { generateInviteToken } from "@/lib/invite-token";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

const MAX_CSV_CHARS = 500_000;
const SAMPLE = 100;

/**
 * Bulk import. Body: { csv } OR { sheetUrl } OR { sheetUrl, tabs: [names] },
 * plus { commit: boolean, defaultLanguage: "AUTO" | "EN" | "AR" }.
 * With `tabs` only the checked tabs are read (an empty list is rejected, there
 * is no default tab). With commit=false nothing is written and a preview with
 * counts and reasons is returned.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const id = (await params).id;
  return inviteAdmin(async ({ prisma, email }) => {
    const eventId = idParam(id);
    const body = await readJsonObject(req);

    const csvInput = str(body, "csv", { max: MAX_CSV_CHARS, label: "CSV text" });
    const sheetUrl = str(body, "sheetUrl", { max: 500, label: "Sheet URL" });
    let tabNames: string[] | undefined;
    if ("tabs" in body) {
      if (!sheetUrl) throw new ApiError(400, "Tabs can only be used with a Google Sheets link");
      if (!Array.isArray(body.tabs) || body.tabs.length === 0 || body.tabs.length > 30) throw new ApiError(400, "Check at least one detected tab before importing");
      tabNames = body.tabs.map((t) => {
        if (typeof t !== "string" || !t.trim() || t.length > 120) throw new ApiError(400, "Tab name is invalid");
        return t;
      });
    }
    if (!csvInput && !sheetUrl) throw new ApiError(400, "Paste CSV text or a Google Sheets link");
    if (csvInput && sheetUrl) throw new ApiError(400, "Use either CSV text or a Google Sheets link, not both");
    const commit = body.commit === true;
    const lang = body.defaultLanguage;
    const defaultLanguage = lang === "EN" || lang === "AR" ? lang : "AUTO";

    const event = await prisma.inviteEvent.findUnique({ where: { id: eventId }, select: { id: true } });
    if (!event) throw new ApiError(404, "Not found");

    let text = csvInput ?? "";
    if (sheetUrl && !tabNames) {
      const fetched = await fetchPublicSheetCsv(sheetUrl);
      if (fetched === null) {
        throw new ApiError(400, "Could not read that sheet. Share it as 'Anyone with the link can view', or paste the CSV instead.");
      }
      text = fetched;
    }
    if (text.length > MAX_CSV_CHARS) throw new ApiError(413, "The sheet is too large");

    const existing = await prisma.invitee.findMany({ where: { eventId }, select: { phone: true, email: true } });
    const existingPhones = new Set(existing.flatMap((e) => (e.phone ? [e.phone] : [])));
    const existingEmails = new Set(existing.flatMap((e) => (e.email ? [e.email.toLowerCase()] : [])));

    let parsed: ParseResult;
    if (tabNames && sheetUrl) {
      const { tabs } = await loadTabTables(sheetUrl, tabNames);
      parsed = parseTabs(tabs, { defaultLanguage, existingPhones, existingEmails });
    } else {
      parsed = parseInviteeCsv(text, { defaultLanguage, existingPhones, existingEmails });
    }
    const summary = {
      headerError: parsed.headerError,
      columnsGuessed: parsed.columnsGuessed,
      toAdd: parsed.rows.length,
      skippedCount: parsed.skipped.length,
      invalidCount: parsed.invalid.length,
      sample: parsed.rows.slice(0, SAMPLE).map((r) => ({ line: r.line, name: r.name, phone: r.phone, email: r.email, language: r.language, sourceTab: r.sourceTab ?? "" })),
      skipped: parsed.skipped.slice(0, SAMPLE),
      invalid: parsed.invalid.slice(0, SAMPLE),
      // Returned for sheet sources so the confirm step imports exactly what was previewed.
      csv: sheetUrl && !tabNames ? text : undefined,
    };

    if (!commit || parsed.headerError) return { ...summary, committed: false, added: 0 };

    const result = await prisma.invitee.createMany({
      data: parsed.rows.map((r) => ({
        eventId,
        name: r.name,
        phone: r.phone,
        email: r.email,
        language: r.language,
        token: generateInviteToken(),
        sourceTab: r.sourceTab ?? "",
      })),
      skipDuplicates: true,
    });
    await logAudit(prisma, {
      action: "IMPORT",
      entity: "Invitee",
      metadata: { email, eventId, added: result.count, skipped: parsed.skipped.length, invalid: parsed.invalid.length },
    });
    return { ...summary, committed: true, added: result.count, csv: undefined };
  });
}
