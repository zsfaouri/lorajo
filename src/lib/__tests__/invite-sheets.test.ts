import { describe, expect, it, vi } from "vitest";

import { guessColumns, mapHeaders, parseInviteeCsv, parseInviteeTable, sheetGidFromUrl, sheetIdFromUrl } from "@/lib/invite-csv";
import { detectTabs, loadTabTables, parseTabs, type SheetsDeps } from "@/lib/invite-sheets";

const URL_NO_GID = "https://docs.google.com/spreadsheets/d/1021Z6KyT-dF97FVJAG3c4Nr6thASDpuhPu-hFC_fTA0/edit?usp=sharing";
const URL_GID = "https://docs.google.com/spreadsheets/d/1021Z6KyT-dF97FVJAG3c4Nr6thASDpuhPu-hFC_fTA0/edit#gid=345";

const TABS: Record<string, string[][]> = {
  Hamza: [["Name", "Phone"]],
  Shouq: [["الاسم", "رقم الهاتف"], ["أحمد", "0791111111"], ["سارة", "0792222222"], ["بدون رقم", ""]],
  Family: [["Name", "Mobile", "Email"], ["Ahmad", "+962 79 111 1111", ""], ["Dina", "0793333333", "dina@example.org"]],
  Notes: [["Todo"], ["buy cake"]],
};

function apiDeps(over: Partial<SheetsDeps> = {}): SheetsDeps {
  return {
    listTabs: vi.fn().mockResolvedValue(Object.keys(TABS).map((title, i) => ({ title, gid: String(i * 10) }))),
    values: vi.fn(async (_id: string, titles: string[]) => Object.fromEntries(titles.map((t) => [t, TABS[t]]))),
    csv: vi.fn().mockResolvedValue(null),
    ...over,
  };
}

describe("tab detection (Sheets API mode)", () => {
  it("lists the real tab names with row counts, contact counts and a preview", async () => {
    const d = await detectTabs(URL_NO_GID, apiDeps());
    expect(d.mode).toBe("api");
    expect(d.tabs.map((t) => t.name)).toEqual(["Hamza", "Shouq", "Family", "Notes"]);
    const by = Object.fromEntries(d.tabs.map((t) => [t.name, t]));
    expect(by.Hamza).toMatchObject({ rowCount: 0, contactCount: 0 });
    expect(by.Shouq).toMatchObject({ rowCount: 3, contactCount: 2 });
    expect(by.Shouq.preview).toEqual([{ name: "أحمد", phone: "962791111111" }, { name: "سارة", phone: "962792222222" }]);
    expect(by.Family.contactCount).toBe(2);
    expect(by.Notes).toMatchObject({ rowCount: 1, contactCount: 0 });
    expect(d.headers).toEqual(expect.arrayContaining(["Name", "الاسم", "Mobile"]));
  });

  it("limits the preview to five contacts", async () => {
    const rows = [["Name", "Phone"], ...Array.from({ length: 12 }, (_, i) => [`G${i}`, `07911100${String(i).padStart(2, "0")}`])];
    const d = await detectTabs(URL_NO_GID, apiDeps({ listTabs: vi.fn().mockResolvedValue([{ title: "Big", gid: "0" }]), values: vi.fn().mockResolvedValue({ Big: rows }) }));
    expect(d.tabs[0].preview).toHaveLength(5);
    expect(d.tabs[0].contactCount).toBe(12);
  });

  it("only reads the checked tabs and rejects unknown ones", async () => {
    const deps = apiDeps();
    const r = await loadTabTables(URL_NO_GID, ["Family"], deps);
    expect(r.tabs.map((t) => t.name)).toEqual(["Family"]);
    expect(deps.values).toHaveBeenCalledWith(expect.any(String), ["Family"]);
    await expect(loadTabTables(URL_NO_GID, ["Nope"], deps)).rejects.toMatchObject({ status: 400 });
  });

  it("rejects links that are not Google Sheets and surfaces read errors as a safe 400", async () => {
    await expect(detectTabs("https://evil.example.org/spreadsheets/d/xxxxxxxxxxxxxxxxxxxxxxxxxxxx", apiDeps())).rejects.toMatchObject({ status: 400 });
    await expect(detectTabs("http://docs.google.com/spreadsheets/d/1021Z6KyT-dF97FVJAG3c4Nr6thASDpuhPu-hFC_fTA0", apiDeps())).rejects.toMatchObject({ status: 400 });
    const err = (await detectTabs(URL_NO_GID, apiDeps({ listTabs: vi.fn().mockRejectedValue(new Error("secret internals 403 key=abc")) })).catch((e: Error) => e)) as Error;
    expect(err.message).not.toContain("secret internals");
    expect(err.message).toMatch(/Share it/);
  });
});

describe("tab detection without Google credentials (CSV export fallback)", () => {
  const noCreds = (csv: string | null) => apiDeps({ listTabs: vi.fn().mockResolvedValue(null), csv: vi.fn().mockResolvedValue(csv) });
  it("reads the single tab named by the gid in the link", async () => {
    const deps = noCreds("Name,Phone\nAhmad,0791111111\nDina,0792222222\n");
    const d = await detectTabs(URL_GID, deps);
    expect(d.mode).toBe("single");
    expect(d.tabs).toHaveLength(1);
    expect(d.tabs[0]).toMatchObject({ name: "gid 345", gid: "345", rowCount: 2, contactCount: 2 });
    expect(deps.csv).toHaveBeenCalledWith(expect.stringContaining("export?format=csv&gid=345"));
  });
  it("names it Sheet 1 when the link has no gid and fails clearly when Google returns HTML", async () => {
    expect((await detectTabs(URL_NO_GID, noCreds("Name,Phone\nA,0791111111"))).tabs[0].name).toBe("Sheet 1");
    await expect(detectTabs(URL_GID, noCreds(null))).rejects.toMatchObject({ status: 400 });
  });
});

describe("parseTabs", () => {
  it("merges the checked tabs, tags each row with its tab and skips duplicates across tabs", () => {
    const shared = [["Name", "Phone"], ["Ahmad", "0791111111"]];
    const r = parseTabs([
      { name: "A", gid: "1", table: shared },
      { name: "B", gid: "2", table: [["Name", "Phone"], ["Ahmad again", "+962791111111"], ["Dina", "0793333333"]] },
    ]);
    expect(r.rows.map((x) => [x.name, x.sourceTab])).toEqual([["Ahmad", "A"], ["Dina", "B"]]);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].reason).toMatch(/another tab/);
  });
  it("reports header problems per tab but still imports the good ones", () => {
    const r = parseTabs([
      { name: "Bad", gid: "1", table: [["Foo", "Bar"], ["x", "y"]] },
      { name: "Good", gid: "2", table: [["Name", "Phone"], ["A", "0791111111"]] },
    ]);
    expect(r.rows).toHaveLength(1);
    expect(r.headerError).toBeNull();
    expect(parseTabs([{ name: "Bad", gid: "1", table: [["Foo"], ["x"]] }]).headerError).toMatch(/Bad:/);
  });
});

describe("header detection, English and Arabic, and column guessing", () => {
  it("recognises the reference aliases", () => {
    expect(mapHeaders(["Guest Name", "WhatsApp Number"])).toEqual({ name: 0, phone: 1 });
    expect(mapHeaders(["الإسم", "الموبايل"])).toEqual({ name: 0, phone: 1 });
    expect(mapHeaders(["المدعو", "رقم الجوال"])).toEqual({ name: 0, phone: 1 });
    expect(mapHeaders(["Contact", "Telephone"])).toEqual({ name: 0, phone: 1 });
    expect(mapHeaders(["Invitee", "Number"])).toEqual({ name: 0, phone: 1 });
    expect(mapHeaders(["اسم الضيف", "واتساب"])).toEqual({ name: 0, phone: 1 });
  });
  it("guesses the columns when the header is not recognised and says so", () => {
    const r = parseInviteeCsv("Column A,Column B\nAhmad Khalil,0791111111\nDina Saleh,0792222222\nOmar,0793333333");
    expect(r.columnsGuessed).toBe(true);
    expect(r.rows.map((x) => x.name)).toEqual(["Ahmad Khalil", "Dina Saleh", "Omar"]);
    expect(r.rows[0].phone).toBe("962791111111");
    // phone column first, name second
    expect(guessColumns([["x", "y"], ["0791111111", "Ahmad"], ["0792222222", "Dina"]])).toEqual({ name: 1, phone: 0 });
  });
  it("does not guess when nothing looks like a phone number, and recognised headers are not marked as guessed", () => {
    expect(parseInviteeCsv("Foo,Bar\nabc,def").headerError).toMatch(/No Name column/);
    expect(parseInviteeCsv("Name,Phone\nA,0791111111").columnsGuessed).toBe(false);
  });
  it("parseInviteeTable accepts already split rows", () => {
    const r = parseInviteeTable([["Name", "Phone"], ["A", "0791111111"]]);
    expect(r.rows).toHaveLength(1);
  });
});

describe("sheet URL helpers", () => {
  it("extracts the id and gid and rejects other hosts", () => {
    expect(sheetIdFromUrl(URL_GID)).toBe("1021Z6KyT-dF97FVJAG3c4Nr6thASDpuhPu-hFC_fTA0");
    expect(sheetGidFromUrl(URL_GID)).toBe("345");
    expect(sheetGidFromUrl(URL_NO_GID)).toBeNull();
    expect(sheetIdFromUrl("https://docs.google.com.evil.org/spreadsheets/d/1021Z6KyT-dF97FVJAG3c4Nr6thASDpuhPu-hFC_fTA0")).toBeNull();
    expect(sheetIdFromUrl("not a url")).toBeNull();
  });
});
