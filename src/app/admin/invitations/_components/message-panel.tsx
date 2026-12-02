"use client";

import { useEffect, useMemo, useState } from "react";

import { DEFAULT_CARD_CONFIG, parseCardConfig } from "@/lib/invite-card-config";
import { FALLBACK_TEMPLATES, PLACEHOLDERS, renderTemplate, templateValuesFor } from "@/lib/invite-template";
import { CardEditor, type CardDraft } from "./card-editor";
import { api, inputClass, primaryBtn, secondaryBtn, type InviteEventRow, type InviteeRow, type Language, type TemplateRow } from "./shared";

/** Chips in the order the owner reads the message. */
const CHIP_ORDER = ["name", "event", "date", "time", "location", "link", "attending_link", "not_attending_link"] as const satisfies readonly (typeof PLACEHOLDERS)[number][];

const DEFAULT_NAME: Record<Language, string> = { EN: "Default invitation (English)", AR: "الدعوة الافتراضية (العربية)" };

/** The template the message panel edits: the active one of the language, else the oldest one. */
export function activeTemplateFor(templates: TemplateRow[], language: Language): TemplateRow | null {
  const ofLanguage = templates.filter((t) => t.language === language);
  return ofLanguage.find((t) => t.isActive) ?? [...ofLanguage].sort((a, b) => a.id.localeCompare(b.id))[0] ?? null;
}

type Draft = { body: string; card: CardDraft };

function draftOf(t: TemplateRow | null, language: Language): Draft {
  return {
    body: t?.body ?? FALLBACK_TEMPLATES[language],
    card: { cardEnabled: true, cardImageUrl: t?.cardImageUrl ?? "", cardConfig: t ? parseCardConfig(t.cardConfig) : { ...DEFAULT_CARD_CONFIG } },
  };
}

/**
 * "Message" panel: one general message body per language. It edits the active
 * template of that language in place (created and made active when missing).
 * Beside it, the final text for a chosen guest with the name and links filled
 * in, plus the card that will be sent with it.
 */
export function MessagePanel({ event, templates, invitees, onChange, notify }: { event: InviteEventRow; templates: TemplateRow[]; invitees: InviteeRow[]; onChange: () => void; notify: (m: string) => void }) {
  const [lang, setLang] = useState<Language>(() => (invitees.some((i) => i.language === "AR") && !invitees.some((i) => i.language === "EN") ? "AR" : "EN"));
  const current = activeTemplateFor(templates, lang);
  const [drafts, setDrafts] = useState<Record<Language, Draft | null>>({ EN: null, AR: null });
  const draft = drafts[lang] ?? draftOf(current, lang);
  const dirty = drafts[lang] !== null && (drafts[lang]!.body !== (current?.body ?? FALLBACK_TEMPLATES[lang]) || JSON.stringify(drafts[lang]!.card) !== JSON.stringify(draftOf(current, lang).card));
  const [busy, setBusy] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [guestId, setGuestId] = useState("");
  const [origin, setOrigin] = useState("https://lorajo.org");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const guests = useMemo(() => invitees.filter((i) => i.language === lang), [invitees, lang]);
  const guest = guests.find((g) => g.id === guestId) ?? guests[0] ?? null;

  const setDraft = (next: Draft) => setDrafts({ ...drafts, [lang]: next });
  const insert = (p: string) => setDraft({ ...draft, body: `${draft.body}${draft.body.endsWith("\n") || draft.body === "" ? "" : " "}{{${p}}}` });

  const preview = useMemo(() => {
    const sample = guest ?? { name: lang === "AR" ? "أحمد حداد" : "Ahmad Haddad", phone: null, token: "xxxxxxxxxxxxxxxxxxxxxxxx", language: lang };
    return renderTemplate(draft.body, templateValuesFor(sample, event, origin));
  }, [draft.body, guest, lang, event, origin]);

  const cardPreviewUrl = useMemo(() => {
    const q = new URLSearchParams();
    q.set("eventId", event.id);
    q.set("language", lang);
    q.set("name", guest?.name ?? (lang === "AR" ? "أحمد حداد" : "Ahmad Haddad"));
    q.set("imageUrl", draft.card.cardImageUrl === "https://" ? "" : draft.card.cardImageUrl);
    q.set("showLogo", draft.card.cardConfig.showLogo ? "true" : "false");
    q.set("showDetails", draft.card.cardConfig.showDetails ? "true" : "false");
    if (current) q.set("templateId", current.id);
    return `/api/admin/invitations/card-preview?${q.toString()}`;
  }, [event.id, lang, guest, draft.card, current]);

  async function save() {
    if (!draft.body.trim()) return;
    setBusy(true);
    try {
      const payload = { body: draft.body, cardEnabled: true, cardImageUrl: draft.card.cardImageUrl === "https://" ? "" : draft.card.cardImageUrl, cardConfig: draft.card.cardConfig };
      if (current) {
        await api(`/api/admin/invitations/templates/${current.id}`, { method: "PUT", body: JSON.stringify({ ...payload, isActive: true }) });
      } else {
        await api("/api/admin/invitations/templates", { method: "POST", body: JSON.stringify({ ...payload, name: DEFAULT_NAME[lang], language: lang, isActive: true }) });
      }
      notify(`${lang === "AR" ? "Arabic" : "English"} message saved. It is used for every guest sent from now on.`);
      setDrafts({ ...drafts, [lang]: null });
      onChange();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save the message");
    } finally {
      setBusy(false);
    }
  }

  const tab = (l: Language, label: string) => (
    <button
      key={l}
      type="button"
      onClick={() => setLang(l)}
      className={`px-4 py-2 text-sm font-medium border-b-2 ${lang === l ? "border-gray-900 text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800"}`}
    >
      {label}
      {drafts[l] && drafts[l] !== null && activeTemplateFor(templates, l)?.body !== drafts[l]!.body ? " *" : ""}
    </button>
  );

  return (
    <section className="bg-white rounded-lg shadow p-4" id="message">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 className="text-lg font-semibold text-gray-900">Message</h2>
        <div className="flex border-b border-gray-200">{tab("EN", "English")}{tab("AR", "Arabic")}</div>
      </div>
      <p className="text-sm text-gray-600 mb-3">Each guest gets this text with their own name and their own link, plus their personalised card.</p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid gap-2">
          <label className="text-sm font-medium text-gray-800" htmlFor={`body-${lang}`}>General message body ({lang === "AR" ? "Arabic" : "English"} guests)</label>
          <div className="flex flex-wrap gap-1.5">
            {CHIP_ORDER.map((p) => (
              <button key={p} type="button" onClick={() => insert(p)} className="px-2 py-0.5 rounded bg-gray-100 text-xs text-gray-700 hover:bg-gray-200 font-mono" title={`Insert {{${p}}}`}>
                {`{{${p}}}`}
              </button>
            ))}
          </div>
          <textarea
            id={`body-${lang}`}
            className={`${inputClass} min-h-72 font-sans leading-relaxed`}
            dir={lang === "AR" ? "rtl" : "ltr"}
            maxLength={2000}
            value={draft.body}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          />
          <p className="text-xs text-gray-500">
            {"{{link}}"} opens the guest&apos;s invitation (the card with the two buttons). {"{{attending_link}}"} and {"{{not_attending_link}}"} record that answer with one tap. {"{{date}}"} and {"{{time}}"} are written in the guest&apos;s language, Amman time.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={save} disabled={busy || !draft.body.trim() || !dirty} className={primaryBtn}>{busy ? "Saving..." : current ? "Save message" : "Save and use this message"}</button>
            {dirty && <button type="button" onClick={() => setDrafts({ ...drafts, [lang]: null })} className={secondaryBtn}>Discard changes</button>}
            <button type="button" onClick={() => setDesignOpen((v) => !v)} className={secondaryBtn}>{designOpen ? "Hide card design" : "Card design"}</button>
            {current ? <span className="text-xs text-gray-500">Editing &quot;{current.name}&quot;{current.isActive ? "" : " (will become the active template)"}</span> : <span className="text-xs text-gray-500">No {lang} template yet: the built-in wording is shown. Saving creates it.</span>}
          </div>
          {designOpen && (
            <CardEditor templateId={current?.id ?? null} eventId={event.id} language={lang} value={draft.card} onChange={(card) => setDraft({ ...draft, card })} showSwitch={false} />
          )}
        </div>

        <div className="grid gap-2 content-start">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-gray-800">Preview for</span>
            <select className={`${inputClass} md:w-auto flex-1`} value={guest?.id ?? ""} onChange={(e) => setGuestId(e.target.value)} aria-label="Preview guest">
              {guests.length === 0 && <option value="">Sample guest (no {lang} guests yet)</option>}
              {guests.slice(0, 500).map((g) => (
                <option key={g.id} value={g.id}>{g.name}{g.phone ? ` (${g.phone})` : " (no phone)"}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_132px]">
            <pre dir={lang === "AR" ? "rtl" : "ltr"} className="whitespace-pre-wrap break-words text-sm bg-[#e7f6df] rounded-lg p-3 text-gray-900 font-sans leading-relaxed border border-green-100">{preview}</pre>
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cardPreviewUrl} alt="Card that will be sent" className="w-full h-auto rounded border border-gray-200 bg-gray-50" style={{ aspectRatio: "3 / 4" }} />
              <p className="text-[11px] text-gray-500 mt-1 text-center">Card sent with the text</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
