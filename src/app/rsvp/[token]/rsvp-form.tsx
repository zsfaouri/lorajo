"use client";

import { useEffect, useRef, useState } from "react";

import { shouldAutoRecord, type RsvpAnswer as Answer, type RsvpState } from "@/lib/rsvp-auto";

type Language = "EN" | "AR";

const COPY = {
  EN: {
    brand: "Luweibdeh Old Residents Association",
    yes: "Attending",
    no: "Not attending",
    party: "How many guests, including you",
    note: "Note (optional)",
    notePlaceholder: "Anything you would like us to know",
    save: "Save",
    saving: "Saving...",
    savedDetails: "Saved",
    sending: "Sending...",
    recording: "Recording your answer...",
    thanksYes: "You are attending. Thank you, we look forward to seeing you.",
    thanksNo: "You will not be attending. Thank you for letting us know.",
    recordedAt: (t: string) => `Recorded ${t}`,
    change: "Change my answer",
    closed: "Responses for this event are now closed. Please contact the association if you need to make a change.",
    errorGeneric: "We could not send your answer. Please try again.",
    errorRate: "Too many attempts. Please wait a moment and try again.",
    cardAlt: (n: string) => `Invitation for ${n}`,
    saveCard: "Save invitation",
    invitationFor: "A personal invitation for",
    date: "Date",
    time: "Time",
    location: "Location",
  },
  AR: {
    brand: "جمعية سكان جبل اللويبدة القدامى",
    yes: "سأحضر",
    no: "أعتذر عن الحضور",
    party: "عدد الضيوف بمن فيهم أنتم",
    note: "ملاحظة (اختياري)",
    notePlaceholder: "أي أمر ترغبون في إبلاغنا به",
    save: "حفظ",
    saving: "جارٍ الحفظ...",
    savedDetails: "تم الحفظ",
    sending: "جارٍ الإرسال...",
    recording: "جارٍ تسجيل إجابتكم...",
    thanksYes: "تم تسجيل حضوركم. شكراً لكم، بانتظاركم.",
    thanksNo: "تم تسجيل اعتذاركم. شكراً لإبلاغنا.",
    recordedAt: (t: string) => `تم التسجيل ${t}`,
    change: "تغيير إجابتي",
    closed: "تم إغلاق باب الردود على هذه الدعوة. يرجى التواصل مع الجمعية لإجراء أي تعديل.",
    errorGeneric: "تعذر إرسال إجابتكم. يرجى المحاولة مرة أخرى.",
    errorRate: "محاولات كثيرة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.",
    cardAlt: (n: string) => `دعوة ${n}`,
    saveCard: "حفظ الدعوة",
    invitationFor: "دعوة خاصة إلى",
    date: "التاريخ",
    time: "الوقت",
    location: "المكان",
  },
} as const;

type Saved = { rsvp: Answer; partySize: number; note: string; respondedAt: string | null; fromLink: boolean };

type Props = {
  token: string;
  language: Language;
  guestName: string;
  eventTitle: string;
  eventDate: string;
  eventTime: string;
  eventLocation: string;
  eventDetails: string;
  closed: boolean;
  initial: { rsvp: RsvpState; partySize: number; note: string; respondedAt: string | null };
  /** From ?response=YES or ?response=NO in the WhatsApp links: recorded in the browser on load, the guest can change it. */
  preselect?: Answer | null;
  /** The personalised card (the design with the guest's name and the event details). */
  cardUrl: string;
};

/** LORA heritage green and the dark poster background. */
const GREEN = "#01963c";
const BG = "#0b0f14";
const BG_PANEL = "#141a22";

function formatRecorded(iso: string | null, language: Language): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(language === "AR" ? "ar-JO-u-nu-latn" : "en-GB", {
    timeZone: "Asia/Amman",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

function Check() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <circle cx="12" cy="12" r="11" fill={GREEN} />
      <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RsvpForm(props: Props) {
  const t = COPY[props.language];
  const ar = props.language === "AR";
  const [saved, setSaved] = useState<Saved | null>(
    props.initial.rsvp === "PENDING"
      ? null
      : { rsvp: props.initial.rsvp, partySize: props.initial.partySize, note: props.initial.note, respondedAt: props.initial.respondedAt, fromLink: false },
  );
  const autoRecord = shouldAutoRecord({ response: props.preselect ?? null, current: props.initial.rsvp, closed: props.closed });
  const [editing, setEditing] = useState(false);
  const [partySize, setPartySize] = useState(props.initial.partySize || 1);
  const [note, setNote] = useState(props.initial.note);
  const [detailsSaved, setDetailsSaved] = useState(false);
  // Which request is in flight: an answer button, the auto record from the link, or the follow-up details.
  const [busy, setBusy] = useState<Answer | "auto" | "details" | null>(autoRecord ? "auto" : null);
  const [message, setMessage] = useState<string | null>(null);
  // If the card image fails to load the same wording is shown as text.
  const [cardFailed, setCardFailed] = useState(false);
  const autoRan = useRef(false);

  async function record(answer: Answer, opts: { kind: Answer | "auto" | "details"; partySize?: number; note?: string }): Promise<boolean> {
    // One tap records the answer. Guests: 1 by default (kept when the same answer is confirmed again).
    const size = opts.partySize ?? (saved?.rsvp === answer ? saved.partySize : 1);
    const text = opts.note ?? saved?.note ?? props.initial.note ?? "";
    setBusy(opts.kind);
    setMessage(null);
    try {
      const res = await fetch("/api/rsvp/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: props.token, rsvp: answer, partySize: answer === "YES" ? size : undefined, note: text }),
      });
      if (res.status === 403) {
        setMessage(t.closed);
        return false;
      }
      if (res.status === 429) {
        setMessage(t.errorRate);
        return false;
      }
      if (!res.ok) {
        setMessage(t.errorGeneric);
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as { respondedAt?: string };
      const respondedAt = typeof data.respondedAt === "string" ? data.respondedAt : new Date().toISOString();
      setSaved({ rsvp: answer, partySize: answer === "YES" ? size : 1, note: text, respondedAt, fromLink: opts.kind === "auto" });
      setPartySize(answer === "YES" ? size : 1);
      setNote(text);
      setDetailsSaved(opts.kind === "details");
      setEditing(false);
      return true;
    } catch {
      setMessage(t.errorGeneric);
      return false;
    } finally {
      setBusy(null);
    }
  }

  // Links from the WhatsApp message: record the answer as soon as the page runs in a real browser.
  useEffect(() => {
    if (!autoRecord || autoRan.current || !props.preselect) return;
    autoRan.current = true;
    void record(props.preselect, { kind: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showButtons = !props.closed && busy !== "auto" && (!saved || editing);
  const showConfirmation = Boolean(saved) && !editing && busy !== "auto";
  const recorded = saved ? formatRecorded(saved.respondedAt, props.language) : "";
  const facts = [props.eventDate, props.eventTime, props.eventLocation].filter(Boolean);

  const answerBtn = "min-h-16 w-full rounded-2xl border-2 px-3 py-3 text-lg font-semibold leading-tight transition-opacity disabled:opacity-60 active:opacity-80";
  const field = "min-h-12 w-full rounded-xl border px-3 py-2 text-base text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[#01963c]";
  const fieldStyle = { background: BG, borderColor: "rgba(255,255,255,0.18)" } as const;

  return (
    <main dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"} className="min-h-screen" style={{ background: BG, color: "#ffffff" }}>
      <div className="mx-auto w-full" style={{ maxWidth: 520 }}>
        {/* 1. The design: the whole first screen. */}
        {!cardFailed ? (
          <figure className="m-0 flex items-center justify-center" style={{ background: BG }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={props.cardUrl}
              alt={t.cardAlt(props.guestName)}
              className="block h-auto w-full"
              style={{ maxHeight: "82vh", objectFit: "contain" }}
              loading="eager"
              fetchPriority="high"
              decoding="async"
              onError={() => setCardFailed(true)}
            />
          </figure>
        ) : (
          <section className="px-5 pt-10 pb-6 text-center" aria-label={t.cardAlt(props.guestName)}>
            <p className="text-xs opacity-70">{t.brand}</p>
            <h1 className="mt-3 text-3xl font-bold leading-tight">{props.eventTitle}</h1>
            <p className="mt-6 text-sm opacity-80">{t.invitationFor}</p>
            <p className="mt-1 text-2xl font-bold">{props.guestName}</p>
            <dl className="mt-6 space-y-1 text-sm opacity-90">
              {props.eventDate && <div><dt className="inline opacity-60">{t.date}: </dt><dd className="inline">{props.eventDate}</dd></div>}
              {props.eventTime && <div><dt className="inline opacity-60">{t.time}: </dt><dd className="inline">{props.eventTime}</dd></div>}
              {props.eventLocation && <div><dt className="inline opacity-60">{t.location}: </dt><dd className="inline">{props.eventLocation}</dd></div>}
              {props.eventDetails && <div><dd>{props.eventDetails}</dd></div>}
            </dl>
          </section>
        )}

        {/* 2. The answer, directly beneath the card. */}
        <div className="px-3 pt-3 pb-2" data-testid="answer">
          {busy === "auto" && (
            <p className="py-4 text-center text-base" role="status" aria-live="polite">
              {t.recording}
            </p>
          )}

          {showButtons && (
            <div className="grid grid-cols-2 gap-3">
              {(["YES", "NO"] as const).map((a) => {
                const filled = a === "YES";
                return (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={saved?.rsvp === a}
                    disabled={busy !== null}
                    onClick={() => void record(a, { kind: a })}
                    className={answerBtn}
                    style={{ borderColor: filled ? GREEN : "rgba(255,255,255,0.85)", background: filled ? GREEN : "transparent", color: "#fff" }}
                  >
                    {busy === a ? t.sending : a === "YES" ? t.yes : t.no}
                  </button>
                );
              })}
            </div>
          )}

          {showConfirmation && saved && (
            <div role="status" aria-live="polite" className="rounded-2xl p-4" style={{ background: BG_PANEL }}>
              <div className="flex items-start gap-3">
                <Check />
                <div>
                  <p className="text-base font-medium" style={{ color: "#4ade80" }}>
                    {saved.rsvp === "YES" ? t.thanksYes : t.thanksNo}
                  </p>
                  {recorded && (
                    <p className="mt-1 text-xs opacity-60" suppressHydrationWarning>
                      {t.recordedAt(recorded)}
                    </p>
                  )}
                </div>
              </div>

              {!props.closed && (
                <div className="mt-4 grid gap-3">
                  {saved.rsvp === "YES" && (
                    <label className="grid gap-1 text-sm">
                      <span className="opacity-80">{t.party}</span>
                      <select
                        value={partySize}
                        onChange={(e) => {
                          setPartySize(Number(e.target.value));
                          setDetailsSaved(false);
                        }}
                        className={field}
                        style={fieldStyle}
                      >
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="grid gap-1 text-sm">
                    <span className="opacity-80">{t.note}</span>
                    <textarea
                      value={note}
                      maxLength={300}
                      rows={2}
                      placeholder={t.notePlaceholder}
                      onChange={(e) => {
                        setNote(e.target.value);
                        setDetailsSaved(false);
                      }}
                      className={field}
                      style={fieldStyle}
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={busy !== null || (detailsSaved && partySize === saved.partySize && note === saved.note)}
                      onClick={() => void record(saved.rsvp, { kind: "details", partySize, note })}
                      className="min-h-11 rounded-full px-6 text-sm font-semibold text-white disabled:opacity-50"
                      style={{ background: GREEN }}
                    >
                      {busy === "details" ? t.saving : t.save}
                    </button>
                    {detailsSaved && partySize === saved.partySize && note === saved.note && (
                      <span className="text-sm" style={{ color: "#4ade80" }}>
                        {t.savedDetails}
                      </span>
                    )}
                    <span className="flex-1" />
                    <button type="button" onClick={() => setEditing(true)} className="min-h-11 text-sm underline underline-offset-4 opacity-80">
                      {t.change}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {props.closed && (
            <p className="mt-2 text-sm opacity-80" role="status">
              {t.closed}
            </p>
          )}

          {message && (
            <p className="mt-3 text-sm" style={{ color: "#fca5a5" }} role="alert">
              {message}
            </p>
          )}
        </div>

        {/* 3. Below the fold: save the card, and the facts as selectable text. */}
        <div className="px-4 pb-10 pt-2 text-center">
          <a href={props.cardUrl} download="invitation.jpg" className="text-sm underline underline-offset-4 opacity-80">
            {t.saveCard}
          </a>
          {facts.length > 0 && (
            <p className="mt-3 select-text text-xs leading-relaxed opacity-60" style={{ userSelect: "text" }}>
              {facts.join(" · ")}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
