"use client";

import { useEffect, useMemo, useState } from "react";

import { CARD_LIMITS, type CardAlign, type CardConfig, type CardFont } from "@/lib/invite-card-config";
import { inputClass, smallBtn, type Language } from "./shared";

export type CardDraft = { cardEnabled: boolean; cardImageUrl: string; cardConfig: CardConfig };

const DEFAULT_SAMPLE: Record<Language, string> = { AR: "أحمد حداد", EN: "Ahmad Haddad" };

/**
 * "Personalised card" section of the template editor: switch, image source,
 * layout controls and a live preview rendered by the server (the same code
 * that renders the real cards), so what the admin sees is what guests get.
 */
export function CardEditor({ templateId, language, value, onChange }: { templateId: string | null; language: Language; value: CardDraft; onChange: (next: CardDraft) => void }) {
  const [sample, setSample] = useState(DEFAULT_SAMPLE.AR);
  const [sampleLanguage, setSampleLanguage] = useState<Language>("AR");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [loading, setLoading] = useState(false);
  const c = value.cardConfig;

  const set = (patch: Partial<CardConfig>) => onChange({ ...value, cardConfig: { ...c, ...patch } });

  // The preview URL carries every unsaved value; the server clamps it like a real save would.
  const target = useMemo(() => {
    const q = new URLSearchParams();
    if (templateId) q.set("templateId", templateId);
    q.set("name", sample.trim() || DEFAULT_SAMPLE[sampleLanguage]);
    q.set("language", sampleLanguage);
    q.set("imageUrl", value.cardImageUrl);
    q.set("x", String(c.x));
    q.set("y", String(c.y));
    q.set("align", c.align);
    q.set("nameSize", String(c.nameSize));
    q.set("prefixSize", String(c.prefixSize));
    q.set("prefixAr", c.prefixAr);
    q.set("prefixEn", c.prefixEn);
    q.set("color", c.color);
    q.set("shadow", c.shadow ? "true" : "false");
    q.set("font", c.font);
    return `/api/admin/invitations/card-preview?${q.toString()}`;
  }, [templateId, sample, sampleLanguage, value.cardImageUrl, c]);

  // Debounce: sliders fire many changes per second, the server renders one image per pause.
  useEffect(() => {
    if (!value.cardEnabled) return;
    setLoading(true);
    const t = setTimeout(() => {
      setPreviewError(false);
      setPreviewUrl(target);
    }, 450);
    return () => clearTimeout(t);
  }, [target, value.cardEnabled]);

  useEffect(() => {
    setSample(DEFAULT_SAMPLE[language]);
    setSampleLanguage(language);
  }, [language]);

  const num = (key: "x" | "y" | "nameSize" | "prefixSize", label: string, min: number, max: number, step: number) => (
    <label className="grid gap-1 text-xs text-gray-700">
      <span className="flex justify-between"><span>{label}</span><span className="font-mono text-gray-500">{c[key]}</span></span>
      <input type="range" min={min} max={max} step={step} value={c[key]} onChange={(e) => set({ [key]: Number(e.target.value) } as Partial<CardConfig>)} />
    </label>
  );

  return (
    <div className="border border-gray-100 rounded p-3 bg-gray-50">
      <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
        <input type="checkbox" checked={value.cardEnabled} onChange={(e) => onChange({ ...value, cardEnabled: e.target.checked })} />
        Personalised card: draw each guest&apos;s name on the poster
      </label>
      <p className="text-xs text-gray-500 mt-1">
        When on, the card replaces the static image for this template: it is sent as the WhatsApp image (Meta, Personal, OpenWA), shown on the guest&apos;s RSVP page, and can be downloaded per guest for manual sending.
      </p>

      {value.cardEnabled && (
        <div className="mt-3 grid gap-4 md:grid-cols-[1fr_minmax(220px,300px)]">
          <div className="grid gap-3">
            <div className="grid gap-1 text-xs text-gray-700">
              <span>Image source</span>
              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-1"><input type="radio" name="cardImage" checked={value.cardImageUrl === ""} onChange={() => onChange({ ...value, cardImageUrl: "" })} /> Built-in poster (Imshi ta nimshi)</label>
                <label className="flex items-center gap-1"><input type="radio" name="cardImage" checked={value.cardImageUrl !== ""} onChange={() => onChange({ ...value, cardImageUrl: value.cardImageUrl || "https://" })} /> Image URL or Drive file id</label>
              </div>
              {value.cardImageUrl !== "" && (
                <input className={inputClass} placeholder="https://... (JPEG or PNG, up to 3 MB) or a Google Drive file id" value={value.cardImageUrl} onChange={(e) => onChange({ ...value, cardImageUrl: e.target.value })} />
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {num("x", "Horizontal anchor (% of width)", CARD_LIMITS.x.min, CARD_LIMITS.x.max, 0.5)}
              {num("y", "Vertical centre (% of height)", CARD_LIMITS.y.min, CARD_LIMITS.y.max, 0.5)}
              {num("nameSize", "Name size (% of width)", CARD_LIMITS.nameSize.min, CARD_LIMITS.nameSize.max, 0.1)}
              {num("prefixSize", "Prefix size (% of width)", CARD_LIMITS.prefixSize.min, CARD_LIMITS.prefixSize.max, 0.1)}
            </div>

            <div className="grid gap-2 sm:grid-cols-3 text-xs text-gray-700">
              <label className="grid gap-1">
                <span>Alignment</span>
                <select className={inputClass} value={c.align} onChange={(e) => set({ align: e.target.value as CardAlign })}>
                  <option value="right">Right (like the poster)</option>
                  <option value="center">Centre</option>
                  <option value="left">Left</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span>Font</span>
                <select className={inputClass} value={c.font} onChange={(e) => set({ font: e.target.value as CardFont })}>
                  <option value="kufi">Noto Kufi Arabic (bold)</option>
                  <option value="naskh">Noto Naskh Arabic (bold)</option>
                  <option value="sans">Noto Sans (Latin)</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span>Colour</span>
                <span className="flex items-center gap-2">
                  <input type="color" value={c.color} onChange={(e) => set({ color: e.target.value })} aria-label="Text colour" />
                  <input className={inputClass} value={c.color} maxLength={7} onChange={(e) => set({ color: e.target.value })} />
                </span>
              </label>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 text-xs text-gray-700">
              <label className="grid gap-1">
                <span>Prefix line, Arabic guests (empty hides it)</span>
                <input className={inputClass} dir="rtl" maxLength={CARD_LIMITS.prefixMax} value={c.prefixAr} onChange={(e) => set({ prefixAr: e.target.value })} />
              </label>
              <label className="grid gap-1">
                <span>Prefix line, English guests (empty hides it)</span>
                <input className={inputClass} maxLength={CARD_LIMITS.prefixMax} value={c.prefixEn} onChange={(e) => set({ prefixEn: e.target.value })} />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-gray-700">
              <input type="checkbox" checked={c.shadow} onChange={(e) => set({ shadow: e.target.checked })} />
              Soft dark shadow behind the text (like the poster text)
            </label>

            <div className="flex flex-wrap items-end gap-2 text-xs text-gray-700">
              <label className="grid gap-1 flex-1 min-w-40">
                <span>Sample name for the preview</span>
                <input className={inputClass} dir="auto" value={sample} onChange={(e) => setSample(e.target.value)} />
              </label>
              <select className={inputClass + " w-auto"} value={sampleLanguage} onChange={(e) => setSampleLanguage(e.target.value as Language)} aria-label="Sample language">
                <option value="AR">Arabic guest</option>
                <option value="EN">English guest</option>
              </select>
              <button type="button" className={smallBtn} onClick={() => setSample("الدكتور عبد الرحمن محمد عبد الكريم القاضي")}>Try a long name</button>
            </div>
            <p className="text-xs text-gray-500">Long names shrink to fit, or wrap onto two lines. Save the template to apply the layout to real cards.</p>
          </div>

          <div>
            <p className="text-xs text-gray-500 mb-1">Live preview{loading ? " (rendering...)" : ""}</p>
            <div className="relative rounded border border-gray-200 bg-white overflow-hidden" style={{ aspectRatio: "1004 / 1323" }}>
              {previewUrl && !previewError && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={previewUrl} alt="Card preview" className="block w-full h-auto" onLoad={() => setLoading(false)} onError={() => { setLoading(false); setPreviewError(true); }} />
              )}
              {previewError && <p className="absolute inset-0 flex items-center justify-center p-3 text-center text-xs text-red-700">The preview could not be rendered. Check the image source.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
