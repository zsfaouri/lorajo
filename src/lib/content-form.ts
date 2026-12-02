/**
 * Pure helpers that turn stored section JSON into admin form values and back.
 *
 * The rule that keeps the public site unchanged when nothing is edited: the form only ever sends
 * a PATCH with the fields the admin actually changed. Everything else in the stored JSON (other
 * fields, keys the schema does not know about) is left exactly as it was.
 *
 * Client-safe: no database or server imports in this file.
 */
import type { FieldDef } from "@/lib/content-schema";

export type Json = Record<string, unknown>;
/** Form state: one entry per schema field, keyed by `field.key`. */
export type FormValues = Record<string, unknown>;
/** Changed fields only. A `null` value removes the key (the site goes back to the default). */
export type ContentPatch = { content: Record<string, unknown>; settings: Record<string, unknown> };
export type LinkValue = { label: string; href: string };

export const LIMITS = {
  text: 500,
  textarea: 5000,
  url: 1000,
  linkLabel: 200,
  items: 100,
  rawJsonChars: 200_000,
  rawJsonDepth: 10,
} as const;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export class ContentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentValidationError";
  }
}

export function isPlainObject(value: unknown): value is Json {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ---- dotted paths ("socialLinks.instagram") ----

export function getPath(source: Json | null | undefined, path: string): unknown {
  let current: unknown = source;
  for (const part of path.split(".")) {
    if (!isPlainObject(current)) return undefined;
    current = current[part];
  }
  return current;
}

function setPath(target: Json, path: string, value: unknown) {
  const parts = path.split(".");
  let current = target;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(current[part])) current[part] = {};
    current = current[part] as Json;
  }
  current[parts[parts.length - 1]] = value;
}

function deletePath(target: Json, path: string) {
  const parts = path.split(".");
  let current: unknown = target;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(current)) return;
    current = current[part];
  }
  if (isPlainObject(current)) delete current[parts[parts.length - 1]];
}

// ---- stored JSON -> form ----

function listItemToForm(field: FieldDef, item: Json): Json {
  const out: Json = {};
  for (const sub of field.itemFields ?? []) out[sub.key] = typeof item[sub.key] === "string" ? item[sub.key] : "";
  return out;
}

/** The value the admin sees for one field: the stored value, or what the site shows when nothing is stored. */
export function fieldToForm(field: FieldDef, content: Json, settings: Json): unknown {
  const store = field.store === "settings" ? settings : content;
  const raw = getPath(store, field.key);
  switch (field.kind) {
    case "text":
    case "textarea":
    case "image": {
      if (typeof raw === "string") return raw;
      if (field.fallbackKey && typeof content[field.fallbackKey] === "string") return content[field.fallbackKey];
      return typeof field.default === "string" ? field.default : "";
    }
    case "paragraphs": {
      if (Array.isArray(raw)) {
        return raw
          .map((item) => (typeof item === "string" ? item : isPlainObject(item) && typeof item.src === "string" ? item.src : null))
          .filter((item): item is string => item !== null);
      }
      if (typeof raw === "string" && raw.trim()) return [raw];
      return clone(Array.isArray(field.default) ? field.default : []);
    }
    case "link": {
      if (isPlainObject(raw)) return { label: typeof raw.label === "string" ? raw.label : "", href: typeof raw.href === "string" ? raw.href : "" };
      const fallback = isPlainObject(field.default) ? field.default : {};
      return { label: typeof fallback.label === "string" ? fallback.label : "", href: typeof fallback.href === "string" ? fallback.href : "" };
    }
    case "list": {
      const source = Array.isArray(raw) ? raw : Array.isArray(field.default) ? field.default : [];
      return source.filter(isPlainObject).map((item) => listItemToForm(field, item));
    }
  }
}

export function toFormValues(fields: readonly FieldDef[], content: Json | null | undefined, settings: Json | null | undefined): FormValues {
  const safeContent = isPlainObject(content) ? content : {};
  const safeSettings = isPlainObject(settings) ? settings : {};
  const out: FormValues = {};
  for (const field of fields) out[field.key] = fieldToForm(field, safeContent, safeSettings);
  return out;
}

// ---- form -> patch ----

/** Only the fields whose form value differs from the value the form was opened with. `resetKeys` become removals. */
export function buildPatch(fields: readonly FieldDef[], initial: FormValues, current: FormValues, resetKeys: ReadonlySet<string> = new Set()): ContentPatch {
  const patch: ContentPatch = { content: {}, settings: {} };
  for (const field of fields) {
    const target = field.store === "settings" ? patch.settings : patch.content;
    if (resetKeys.has(field.key)) {
      target[field.key] = null;
      continue;
    }
    if (!same(initial[field.key], current[field.key])) target[field.key] = clone(current[field.key]);
  }
  return patch;
}

export function patchIsEmpty(patch: ContentPatch) {
  return Object.keys(patch.content).length === 0 && Object.keys(patch.settings).length === 0;
}

// ---- validation (server side) ----

function cleanString(value: unknown, max: number, what: string, multiline: boolean): string {
  if (typeof value !== "string") throw new ContentValidationError(`${what} must be text.`);
  let out = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  if (!multiline) out = out.replace(/[\r\n]+/g, " ");
  return out.slice(0, max);
}

function cleanImageUrl(value: unknown, what: string): string {
  const out = cleanString(value, LIMITS.url, what, false).trim();
  if (out && !/^(\/(?!\/)|https?:\/\/)/i.test(out)) throw new ContentValidationError(`${what} must start with / or https://`);
  return out;
}

function cleanHref(value: unknown, what: string): string {
  const out = cleanString(value, LIMITS.url, what, false).trim();
  if (out && !/^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i.test(out)) throw new ContentValidationError(`${what} must start with /, #, https://, mailto: or tel:`);
  return out;
}

function cleanFieldValue(field: FieldDef, value: unknown): unknown {
  const what = `"${field.label}"`;
  switch (field.kind) {
    case "text":
      return cleanString(value, LIMITS.text, what, false);
    case "textarea":
      return cleanString(value, LIMITS.textarea, what, true);
    case "image":
      return cleanImageUrl(value, what);
    case "paragraphs": {
      if (!Array.isArray(value)) throw new ContentValidationError(`${what} must be a list.`);
      const items = value.slice(0, LIMITS.items).map((item) => {
        if (field.itemStyle === "images") return cleanImageUrl(item, what);
        return cleanString(item, field.itemStyle === "lines" ? LIMITS.text : LIMITS.textarea, what, field.itemStyle !== "lines");
      });
      return items.filter((item) => item.trim().length > 0);
    }
    case "link": {
      if (!isPlainObject(value)) throw new ContentValidationError(`${what} must have a text and a link.`);
      return { label: cleanString(value.label ?? "", LIMITS.linkLabel, what, false), href: cleanHref(value.href ?? "", what) };
    }
    case "list": {
      if (!Array.isArray(value)) throw new ContentValidationError(`${what} must be a list.`);
      return value.slice(0, LIMITS.items).map((item) => {
        if (!isPlainObject(item)) throw new ContentValidationError(`${what} has an invalid item.`);
        // Explicit picking: only the sub-fields the schema lists are stored. Empty ones are left out
        // so the site uses that sub-field's default.
        const out: Json = {};
        for (const sub of field.itemFields ?? []) {
          const raw = item[sub.key];
          if (raw === undefined || raw === null) continue;
          const cleaned = sub.kind === "image" ? cleanImageUrl(raw, `${what} ${sub.label}`) : cleanString(raw, LIMITS.text, `${what} ${sub.label}`, false);
          if (cleaned !== "") out[sub.key] = cleaned;
        }
        return out;
      });
    }
  }
}

/**
 * Validates a patch against the field list: unknown keys are rejected, values are type-checked,
 * cleaned and clamped. Returns a new patch that is safe to merge into the stored JSON.
 */
export function sanitizePatch(fields: readonly FieldDef[], patch: unknown): ContentPatch {
  if (!isPlainObject(patch)) throw new ContentValidationError("Invalid form data.");
  const out: ContentPatch = { content: {}, settings: {} };
  for (const store of ["content", "settings"] as const) {
    const part = patch[store];
    if (part === undefined || part === null) continue;
    if (!isPlainObject(part)) throw new ContentValidationError("Invalid form data.");
    for (const [key, value] of Object.entries(part)) {
      const field = fields.find((item) => item.key === key && (item.store ?? "content") === store);
      if (!field) throw new ContentValidationError(`Unknown field "${key}".`);
      out[store][key] = value === null ? null : cleanFieldValue(field, value);
    }
  }
  return out;
}

/** Merges validated changes into stored JSON. Keys that are not in `changes` are preserved untouched. */
export function applyPatch(original: unknown, changes: Record<string, unknown>): Json {
  const out: Json = isPlainObject(original) ? clone(original) : {};
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) deletePath(out, key);
    else setPath(out, key, value);
  }
  return out;
}

/** Advanced (JSON) mode: any plain JSON object within size and depth limits, without prototype keys. */
export function sanitizeRawJson(value: unknown, what = "JSON"): Json {
  if (!isPlainObject(value)) throw new ContentValidationError(`${what} must be a JSON object.`);
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new ContentValidationError(`${what} is not valid JSON.`);
  }
  if (serialized.length > LIMITS.rawJsonChars) throw new ContentValidationError(`${what} is too large.`);
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > LIMITS.rawJsonDepth) throw new ContentValidationError(`${what} is nested too deeply.`);
    if (Array.isArray(node)) return node.map((item) => walk(item, depth + 1));
    if (isPlainObject(node)) {
      const out: Json = {};
      for (const [key, item] of Object.entries(node)) {
        if (FORBIDDEN_KEYS.has(key)) continue;
        out[key] = walk(item, depth + 1);
      }
      return out;
    }
    return node;
  };
  return walk(JSON.parse(serialized), 0) as Json;
}
