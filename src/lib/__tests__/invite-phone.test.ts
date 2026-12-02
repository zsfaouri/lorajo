import { describe, expect, it } from "vitest";

import { normalizePhone, toAsciiDigits } from "@/lib/invite-phone";

describe("normalizePhone (Jordan default)", () => {
  it.each([
    ["0791234567", "962791234567"],
    ["079 123 4567", "962791234567"],
    ["079-123-4567", "962791234567"],
    ["791234567", "962791234567"],
    ["+962791234567", "962791234567"],
    ["+962 79 123 4567", "962791234567"],
    ["00962791234567", "962791234567"],
    ["962791234567", "962791234567"],
    ["+962 (0) 79 123 4567", "962791234567"],
    ["+9620791234567", "962791234567"],
    ["06 5123456", "96265123456"],
    ["+971501234567", "971501234567"],
    ["00971501234567", "971501234567"],
    ["971501234567", "971501234567"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("converts Arabic-Indic and Persian digits", () => {
    expect(toAsciiDigits("٠٧٩١٢٣٤٥٦٧")).toBe("0791234567");
    expect(normalizePhone("٠٧٩١٢٣٤٥٦٧")).toBe("962791234567");
    expect(normalizePhone("+٩٦٢٧٩١٢٣٤٥٦٧")).toBe("962791234567");
    expect(normalizePhone("۰۷۹۱۲۳۴۵۶۷")).toBe("962791234567");
  });

  it.each([null, undefined, "", "abc", "12345", "0791", "07912345678901234567", "+0123456789", "079123456x", "962 7912345"])(
    "rejects %s",
    (input) => {
      expect(normalizePhone(input as string | null | undefined)).toBeNull();
    },
  );
});
