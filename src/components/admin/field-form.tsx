"use client";

import type { FieldDef } from "@/lib/content-schema";
import type { FormValues, LinkValue } from "@/lib/content-form";

const inputClass = "w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500";
const smallButton = "px-2 py-1 text-xs rounded border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-30";

type Props = {
  fields: readonly FieldDef[];
  values: FormValues;
  /** The values the site shows when nothing is stored (for "Reset to default" and the default hint). */
  defaults: FormValues;
  resetKeys: ReadonlySet<string>;
  onChange: (key: string, value: unknown) => void;
  onReset: (key: string) => void;
  /** Prefix for input ids, unique per form on the page. */
  idPrefix: string;
};

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function describeDefault(field: FieldDef, value: unknown): string {
  if (field.kind === "link") {
    const link = value as LinkValue;
    return link.label || link.href ? `${link.label || "(no text)"} -> ${link.href || "(no link)"}` : "no button";
  }
  if (field.kind === "paragraphs" || field.kind === "list") {
    const count = Array.isArray(value) ? value.length : 0;
    return count === 0 ? "empty list" : `${count} built-in ${count === 1 ? "item" : "items"}`;
  }
  const text = typeof value === "string" ? value : "";
  if (!text) return "empty";
  return text.length > 140 ? `${text.slice(0, 140)}...` : text;
}

function ImagePreview({ src }: { src: string }) {
  if (!src || !/^(\/|https?:\/\/)/i.test(src)) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="mt-2 h-20 w-28 rounded border border-gray-200 bg-gray-50 object-cover" loading="lazy" />
  );
}

function RowButtons({ index, count, onMove, onRemove, what }: { index: number; count: number; onMove: (to: number) => void; onRemove: () => void; what: string }) {
  return (
    <div className="flex shrink-0 gap-1">
      <button type="button" className={smallButton} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={`Move ${what} up`}>
        Up
      </button>
      <button type="button" className={smallButton} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={`Move ${what} down`}>
        Down
      </button>
      <button type="button" className={`${smallButton} text-red-600`} onClick={onRemove} aria-label={`Remove ${what}`}>
        Remove
      </button>
    </div>
  );
}

function StringList({ field, id, value, onChange }: { field: FieldDef; id: string; value: string[]; onChange: (next: string[]) => void }) {
  const style = field.itemStyle ?? "paragraphs";
  const noun = style === "images" ? "picture" : style === "lines" ? "item" : "paragraph";
  return (
    <div className="space-y-2">
      {value.length === 0 ? <p className="text-xs text-gray-500">Nothing here yet.</p> : null}
      {value.map((item, index) => (
        <div key={index} className="flex items-start gap-2">
          <span className="mt-2 w-5 shrink-0 text-right text-xs text-gray-400">{index + 1}</span>
          <div className="min-w-0 flex-1">
            {style === "paragraphs" ? (
              <textarea id={`${id}-${index}`} dir="auto" rows={3} className={inputClass} value={item} onChange={(event) => onChange(value.map((old, i) => (i === index ? event.target.value : old)))} />
            ) : (
              <input id={`${id}-${index}`} dir={style === "images" ? "ltr" : "auto"} type="text" className={inputClass} value={item} onChange={(event) => onChange(value.map((old, i) => (i === index ? event.target.value : old)))} />
            )}
            {style === "images" ? <ImagePreview src={item} /> : null}
          </div>
          <RowButtons index={index} count={value.length} what={`${noun} ${index + 1}`} onMove={(to) => onChange(move(value, index, to))} onRemove={() => onChange(value.filter((_, i) => i !== index))} />
        </div>
      ))}
      <button type="button" className={smallButton} onClick={() => onChange([...value, ""])}>
        Add {noun}
      </button>
    </div>
  );
}

function ItemList({ field, id, value, onChange }: { field: FieldDef; id: string; value: Array<Record<string, string>>; onChange: (next: Array<Record<string, string>>) => void }) {
  const subFields = field.itemFields ?? [];
  const noun = (field.itemLabel ?? "Item").toLowerCase();
  const blank = Object.fromEntries(subFields.map((sub) => [sub.key, ""]));
  return (
    <div className="space-y-3">
      {value.length === 0 ? <p className="text-xs text-gray-500">Nothing here yet.</p> : null}
      {value.map((item, index) => (
        <div key={index} className="rounded-md border border-gray-200 bg-gray-50 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-gray-600">
              {field.itemLabel ?? "Item"} {index + 1}
            </span>
            <RowButtons index={index} count={value.length} what={`${noun} ${index + 1}`} onMove={(to) => onChange(move(value, index, to))} onRemove={() => onChange(value.filter((_, i) => i !== index))} />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {subFields.map((sub) => (
              <div key={sub.key} className={sub.kind === "image" ? "md:col-span-2" : undefined}>
                <label htmlFor={`${id}-${index}-${sub.key}`} className="mb-1 block text-xs font-medium text-gray-600">
                  {sub.label}
                </label>
                <input
                  id={`${id}-${index}-${sub.key}`}
                  type="text"
                  dir={sub.kind === "image" ? "ltr" : "auto"}
                  className={inputClass}
                  value={item[sub.key] ?? ""}
                  placeholder={typeof sub.default === "string" && sub.default ? `Default: ${sub.default}` : undefined}
                  onChange={(event) => onChange(value.map((old, i) => (i === index ? { ...old, [sub.key]: event.target.value } : old)))}
                />
                {sub.kind === "image" ? <ImagePreview src={item[sub.key] ?? ""} /> : null}
              </div>
            ))}
          </div>
        </div>
      ))}
      <button type="button" className={smallButton} onClick={() => onChange([...value, { ...blank }])}>
        Add {noun}
      </button>
    </div>
  );
}

/** A form generated from the content schema: one labelled control per field. No JSON anywhere. */
export function FieldForm({ fields, values, defaults, resetKeys, onChange, onReset, idPrefix }: Props) {
  return (
    <div className="space-y-5">
      {fields.map((field) => {
        const id = `${idPrefix}-${field.key.replace(/\W+/g, "-")}`;
        const value = values[field.key];
        const fallback = defaults[field.key];
        const isDefault = sameValue(value, fallback);
        return (
          <div key={field.key}>
            <label htmlFor={field.kind === "link" ? `${id}-label` : field.kind === "paragraphs" || field.kind === "list" ? undefined : id} className="mb-1 block text-sm font-medium text-gray-800">
              {field.label}
            </label>

            {field.kind === "text" ? <input id={id} type="text" dir="auto" className={inputClass} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(field.key, event.target.value)} /> : null}

            {field.kind === "textarea" ? <textarea id={id} dir="auto" rows={3} className={inputClass} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(field.key, event.target.value)} /> : null}

            {field.kind === "image" ? (
              <>
                <input id={id} type="text" dir="ltr" className={inputClass} value={typeof value === "string" ? value : ""} placeholder="https://... or /lora/..." onChange={(event) => onChange(field.key, event.target.value)} />
                <ImagePreview src={typeof value === "string" ? value : ""} />
              </>
            ) : null}

            {field.kind === "link" ? (
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor={`${id}-label`} className="mb-1 block text-xs font-medium text-gray-600">
                    Button text
                  </label>
                  <input id={`${id}-label`} type="text" dir="auto" className={inputClass} value={(value as LinkValue)?.label ?? ""} onChange={(event) => onChange(field.key, { ...(value as LinkValue), label: event.target.value })} />
                </div>
                <div>
                  <label htmlFor={`${id}-href`} className="mb-1 block text-xs font-medium text-gray-600">
                    Link (for example /en/photo-gallery or https://...)
                  </label>
                  <input id={`${id}-href`} type="text" dir="ltr" className={inputClass} value={(value as LinkValue)?.href ?? ""} onChange={(event) => onChange(field.key, { ...(value as LinkValue), href: event.target.value })} />
                </div>
              </div>
            ) : null}

            {field.kind === "paragraphs" ? <StringList field={field} id={id} value={Array.isArray(value) ? (value as string[]) : []} onChange={(next) => onChange(field.key, next)} /> : null}

            {field.kind === "list" ? <ItemList field={field} id={id} value={Array.isArray(value) ? (value as Array<Record<string, string>>) : []} onChange={(next) => onChange(field.key, next)} /> : null}

            {field.help ? <p className="mt-1 text-xs text-gray-500">{field.help}</p> : null}
            <p className="mt-1 text-xs text-gray-400">
              {resetKeys.has(field.key) ? (
                <span className="text-amber-700">Will go back to the default when you save.</span>
              ) : isDefault ? (
                <span>This is the default.</span>
              ) : (
                <>
                  <span dir="auto">Default: {describeDefault(field, fallback)}</span>{" "}
                  <button type="button" className="text-blue-600 underline hover:text-blue-800" onClick={() => onReset(field.key)}>
                    Reset to default
                  </button>
                </>
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}
