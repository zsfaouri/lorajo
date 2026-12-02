import { describe, expect, it } from "vitest";

import { csvCell, mapHeaders, parseCsv, parseInviteeCsv, sheetCsvUrl, toCsv } from "@/lib/invite-csv";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, CRLF and BOM", () => {
    const rows = parseCsv('﻿Name,Phone\r\n"Khalil, Ahmad","0791234567"\r\n"He said ""hi""",0781111111\r\n');
    expect(rows).toEqual([
      ["Name", "Phone"],
      ["Khalil, Ahmad", "0791234567"],
      ['He said "hi"', "0781111111"],
    ]);
  });
  it("detects semicolon and tab delimiters", () => {
    expect(parseCsv("Name;Phone\nA;1")[0]).toEqual(["Name", "Phone"]);
    expect(parseCsv("Name\tPhone\nA\t1")[1]).toEqual(["A", "1"]);
  });
  it("drops blank lines", () => {
    expect(parseCsv("a,b\n\n,\nc,d\n")).toEqual([["a", "b"], ["c", "d"]]);
  });
});

describe("mapHeaders", () => {
  it("maps English variants", () => {
    expect(mapHeaders(["Name", "Mobile", "E-mail"])).toEqual({ name: 0, phone: 1, email: 2 });
    expect(mapHeaders(["Full Name", "WhatsApp", "Language"])).toEqual({ name: 0, phone: 1, language: 2 });
  });
  it("maps Arabic variants", () => {
    expect(mapHeaders(["الاسم", "رقم الهاتف", "البريد الإلكتروني"])).toEqual({ name: 0, phone: 1, email: 2 });
    expect(mapHeaders(["الاسم", "الجوال"])).toEqual({ name: 0, phone: 1 });
    expect(mapHeaders(["الاسم", "واتساب", "اللغة"])).toEqual({ name: 0, phone: 1, language: 2 });
  });
  it("returns null without a name column", () => {
    expect(mapHeaders(["Phone", "Email"])).toBeNull();
  });
});

describe("parseInviteeCsv", () => {
  it("parses Arabic headers, auto language and normalizes phones", () => {
    const r = parseInviteeCsv("الاسم,رقم الهاتف\nأحمد خليل,٠٧٩١٢٣٤٥٦٧\nJohn Smith,+962 78 111 2222");
    expect(r.headerError).toBeNull();
    expect(r.rows).toEqual([
      { line: 2, name: "أحمد خليل", phone: "962791234567", email: null, language: "AR" },
      { line: 3, name: "John Smith", phone: "962781112222", email: null, language: "EN" },
    ]);
  });
  it("skips duplicate phones in file and existing ones, with reasons", () => {
    const r = parseInviteeCsv("Name,Phone\nA,0791234567\nB,+962791234567\nC,0782222222", {
      existingPhones: new Set(["962782222222"]),
    });
    expect(r.rows.map((x) => x.name)).toEqual(["A"]);
    expect(r.skipped.map((x) => x.reason)).toEqual(["Duplicate phone in this file", "Phone already invited to this event"]);
  });
  it("reports invalid rows with reasons", () => {
    const r = parseInviteeCsv("Name,Phone,Email\n,0791234567,\nBob,12,\nCarol,,not-an-email\nDan,,,\nEve,,eve@example.com");
    expect(r.invalid.map((x) => x.reason)).toEqual([
      "Missing name",
      'Invalid phone number "12"',
      "Invalid email address",
      "Needs a phone number or an email",
    ]);
    expect(r.rows.map((x) => x.name)).toEqual(["Eve"]);
  });
  it("dedupes by email when there is no phone", () => {
    const r = parseInviteeCsv("Name,Email\nA,a@x.org\nB,A@X.ORG");
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toHaveLength(1);
  });
  it("honours a language column and a fixed default", () => {
    const r = parseInviteeCsv("Name,Phone,Language\nA,0791234567,Arabic\nB,0792222222,", { defaultLanguage: "EN" });
    expect(r.rows.map((x) => x.language)).toEqual(["AR", "EN"]);
  });
  it("flags a missing header", () => {
    expect(parseInviteeCsv("Foo,Bar\n1,2").headerError).toMatch(/No Name column/);
    expect(parseInviteeCsv("Name\nA").headerError).toMatch(/Phone or Email/);
    expect(parseInviteeCsv("").headerError).toMatch(/empty/);
  });
});

describe("sheetCsvUrl", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
  it("builds an export URL and keeps gid", () => {
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=123`)).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=123`,
    );
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing`)).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/export?format=csv`,
    );
  });
  it("rejects anything that is not an https docs.google.com spreadsheet", () => {
    expect(sheetCsvUrl(`http://docs.google.com/spreadsheets/d/${id}/edit`)).toBeNull();
    expect(sheetCsvUrl(`https://evil.example/spreadsheets/d/${id}/edit`)).toBeNull();
    expect(sheetCsvUrl(`https://docs.google.com.evil.example/spreadsheets/d/${id}/edit`)).toBeNull();
    expect(sheetCsvUrl("https://user:pw@docs.google.com/spreadsheets/d/" + id)).toBeNull();
    expect(sheetCsvUrl("http://169.254.169.254/latest/meta-data")).toBeNull();
    expect(sheetCsvUrl("not a url")).toBeNull();
  });
});

describe("CSV formula injection guard", () => {
  it.each([
    ["=1+1", "'=1+1"],
    ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-2+3", "'-2+3"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tTAB", "'\tTAB"],
  ])("neutralizes %j", (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });
  it("leaves normal values alone and quotes when needed", () => {
    expect(csvCell("Ahmad")).toBe("Ahmad");
    expect(csvCell("962791234567")).toBe("962791234567");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe("");
    expect(csvCell(3)).toBe("3");
    expect(csvCell("أحمد")).toBe("أحمد");
  });
  it("guards every cell in a row", () => {
    expect(toCsv([["Name", "Note"], ["=HYPERLINK(\"x\")", "ok"]])).toBe('Name,Note\r\n"\'=HYPERLINK(""x"")",ok\r\n');
  });
});
