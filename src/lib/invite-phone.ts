/**
 * Phone normalization for invitations. Output is digits only with the country
 * code (no "+"), which is exactly what wa.me expects. Default country: Jordan.
 */
export const DEFAULT_COUNTRY_CODE = "962";

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EXT_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

/** Converts Arabic-Indic and Persian digits to ASCII digits. */
export function toAsciiDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const a = ARABIC_INDIC.indexOf(ch);
    if (a >= 0) {
      out += String(a);
      continue;
    }
    const b = EXT_ARABIC_INDIC.indexOf(ch);
    out += b >= 0 ? String(b) : ch;
  }
  return out;
}

/**
 * Returns normalized digits (e.g. "962791234567") or null when the value is
 * not a plausible phone number.
 */
export function normalizePhone(
  raw: string | null | undefined,
  defaultCountry: string = DEFAULT_COUNTRY_CODE,
): string | null {
  if (!raw) return null;
  const text = toAsciiDigits(String(raw)).trim();
  if (!text || text.length > 40) return null;

  // Only digits, spaces and common separators are allowed besides a leading +
  if (!/^\+?[\d\s().\-‎‏]+$/.test(text)) return null;

  const hasPlus = text.startsWith("+");
  let digits = text.replace(/\D/g, "");
  if (!digits) return null;

  let international = hasPlus;
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
    international = true;
  }

  if (international) {
    // "+962 07..." style: drop the stray trunk zero after the country code
    if (digits.startsWith(defaultCountry + "0")) {
      digits = defaultCountry + digits.slice(defaultCountry.length + 1);
    }
  } else if (digits.startsWith(defaultCountry)) {
    if (digits.startsWith(defaultCountry + "0")) {
      digits = defaultCountry + digits.slice(defaultCountry.length + 1);
    }
  } else if (digits.startsWith("0")) {
    digits = defaultCountry + digits.slice(1);
  } else if (digits.length === 9 && digits.startsWith("7")) {
    // Jordanian mobile written without the leading zero
    digits = defaultCountry + digits;
  } else if (digits.length <= 10) {
    return null; // ambiguous short number with no country code
  }

  if (digits.length < 8 || digits.length > 15) return null;
  if (digits.startsWith("0")) return null;
  if (digits.startsWith(defaultCountry)) {
    // 962 + 8 digits (landline) or 9 digits (mobile)
    const national = digits.length - defaultCountry.length;
    if (national < 8 || national > 9) return null;
  }
  return digits;
}
