"use client";

import { useEffect, useMemo, useState } from "react";

import { BUILTIN_IMSHI, BUILTIN_STREET, builtinCardImage, type CardConfig } from "@/lib/invite-card-config";
import { inputClass, type Language } from "./shared";

export type CardDraft = { cardEnabled: boolean; cardImageUrl: string; cardConfig: CardConfig };

const DEFAULT_SAMPLE: Record<Language, string> = { AR: "أحمد حداد", EN: "Ahmad Haddad" };

type ImageChoice = "street" | "imshi" | "url";

function choiceOf(source: string): ImageChoice {
  const b = builtinCardImage(source);
  return b ?? "url";
}

/**
 * Card design controls, kept simple: which background (the street card, the
 * Imshi poster or an image URL) and two switches (logo, details block). The
 * preview is rendered by the server with the same code that renders the real
 * cards, with the real event wording when an eventId is given.
 */
export function CardEditor({
  templateId,
  eventId,
  language,
  value,
  onChange,
  showSwitch = true,
}: {
  templateId: string | null;
  /** Preview with this event's title, date, location and background choice. */
  eventId?: string | null;
  language: Language;
  value: CardDraft;
  onChange: (next: CardDraft) => void;
  /** Hide the "personalised card on/off" switch (the message panel always sends the card). */
  showSwitch?: boolean;
}) {
  const [sample, setSample] = useState(DEFAULT_SAMPLE[language]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [loading, setLoading] = useState(false);
  const c = value.cardConfig;
  const choice = choiceOf(value.cardImageUrl);

  const set = (patch: Partial<CardConfig>) => onChange({ ...value, cardConfig: { ...c, ...patch } });

  // The preview URL carries every unsaved value; the server clamps it like a real save would.
  const target = useMemo(() => {
    const q = new URLSearchParams();
    if (templateId) q.set("templateId", templateId);
    if (eventId) q.set("eventId", eventId);
    q.set("name", sample.trim() || DEFAULT_SAMPLE[language]);
    q.set("language", language);
    q.set("imageUrl", value.cardImageUrl);
    q.set("showLogo", c.showLogo ? "true" : "false");
    q.set("showDetails", c.showDetails ? "true" : "false");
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
  }, [templateId, eventId, sample, language, value.cardImageUrl, c]);

  // Debounce: typing fires many changes per second, the server renders one image per pause.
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
  }, [language]);

  const pick = (next: ImageChoice) => {
    if (next === "street") onChange({ ...value, cardImageUrl: BUILTIN_STREET });
    else if (next === "imshi") onChange({ ...value, cardImageUrl: BUILTIN_IMSHI });
    else onChange({ ...value, cardImageUrl: choice === "url" ? value.cardImageUrl : "https://" });
  };

  return (
    <div className="border border-gray-100 rounded p-3 bg-gray-50">
      {showSwitch && (
        <label className="flex items-center gap-2 text-sm font-medium text-gray-800 mb-2">
          <input type="checkbox" checked={value.cardEnabled} onChange={(e) => onChange({ ...value, cardEnabled: e.target.checked })} />
          Personalised card: each guest gets the design with their own name and the event details
        </label>
      )}

      {value.cardEnabled && (
        <div className="grid gap-4 md:grid-cols-[1fr_minmax(200px,260px)]">
          <div className="grid gap-3 text-sm text-gray-800">
            <div className="grid gap-1">
              <span className="text-xs text-gray-600">Card background</span>
              <div className="grid gap-1.5">
                <label className="flex items-center gap-2"><input type="radio" name={`cardImage-${language}`} checked={choice === "street"} onChange={() => pick("street")} /> Luweibdeh street photo (full design: title, name, date, time, location, details)</label>
                <label className="flex items-center gap-2"><input type="radio" name={`cardImage-${language}`} checked={choice === "imshi"} onChange={() => pick("imshi")} /> Imshi ta nimshi poster (name only, the poster carries the text)</label>
                <label className="flex items-center gap-2"><input type="radio" name={`cardImage-${language}`} checked={choice === "url"} onChange={() => pick("url")} /> Image URL or Google Drive file id (full design)</label>
              </div>
              {choice === "url" && (
                <input className={inputClass} placeholder="https://... (JPEG or PNG, portrait, up to 3 MB) or a Google Drive file id" value={value.cardImageUrl} onChange={(e) => onChange({ ...value, cardImageUrl: e.target.value })} />
              )}
            </div>
            {choice !== "imshi" && (
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={c.showLogo} onChange={(e) => set({ showLogo: e.target.checked })} /> Show the LORA logo</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={c.showDetails} onChange={(e) => set({ showDetails: e.target.checked })} /> Show the details block (date, time, location, details)</label>
              </div>
            )}
            <label className="grid gap-1 text-xs text-gray-700">
              <span>Sample guest for the preview</span>
              <input className={inputClass} dir="auto" value={sample} onChange={(e) => setSample(e.target.value)} />
            </label>
            <p className="text-xs text-gray-500">Long names shrink or wrap onto two lines. The event&apos;s Edit event form can pick a different background for one event.</p>
          </div>

          <div>
            <p className="text-xs text-gray-500 mb-1">Live preview{loading ? " (rendering...)" : ""}</p>
            <div className="relative rounded border border-gray-200 bg-white overflow-hidden" style={{ aspectRatio: "3 / 4" }}>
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
