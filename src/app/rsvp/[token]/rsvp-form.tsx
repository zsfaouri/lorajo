"use client";

import { useEffect, useRef, useState } from "react";

import { shouldAutoRecord, type RsvpAnswer as Answer, type RsvpState } from "@/lib/rsvp-auto";

type Language = "EN" | "AR";

const COPY = {
  EN: {
    brand: "Luweibdeh Old Residents Association",
    hello: (n: string) => `Hello ${n},`,
    invited: "You are warmly invited to",
    date: "Date",
    location: "Location",
    question: "Will you be able to attend?",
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
    thanksYes: "Thank you, we have recorded your attendance.",
    thanksNo: "Thank you for letting us know. We have recorded your apology.",
    recordedAt: (t: string) => `Recorded ${t}`,
    change: "Change my answer",
    mistake: "Tapped by mistake?",
    closed: "Responses for this event are now closed. Please contact the association if you need to make a change.",
    errorGeneric: "We could not send your answer. Please try again.",
    errorRate: "Too many attempts. Please wait a moment and try again.",
    cardAlt: "Your personal invitation",
    saveCard: "Save my invitation",
  },
  AR: {
    brand: "جمعية سكان جبل اللويبدة القدامى",
    hello: (n: string) => `أهلاً ${n}،`,
    invited: "يسرنا دعوتكم إلى",
    date: "التاريخ",
    location: "المكان",
    question: "هل ستتمكنون من الحضور؟",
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
    thanksYes: "شكراً لكم، تم تسجيل حضوركم.",
    thanksNo: "شكراً لإبلاغنا. تم تسجيل اعتذاركم.",
    recordedAt: (t: string) => `تم التسجيل ${t}`,
    change: "تغيير إجابتي",
    mistake: "ضغطتم بالخطأ؟",
    closed: "تم إغلاق باب الردود على هذه الدعوة. يرجى التواصل مع الجمعية لإجراء أي تعديل.",
    errorGeneric: "تعذر إرسال إجابتكم. يرجى المحاولة مرة أخرى.",
    errorRate: "محاولات كثيرة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.",
    cardAlt: "بطاقة دعوتكم الشخصية",
    saveCard: "حفظ بطاقة الدعوة",
  },
} as const;

type Saved = { rsvp: Answer; partySize: number; note: string; respondedAt: string | null; fromLink: boolean };

type Props = {
  token: string;
  language: Language;
  firstName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  eventDescription: string;
  closed: boolean;
  initial: { rsvp: RsvpState; partySize: number; note: string; respondedAt: string | null };
  /** From ?response=YES or ?response=NO in the WhatsApp links: recorded in the browser on load, the guest can change it. */
  preselect?: Answer | null;
  /** Personalised card image (poster with the guest's name); null when no template has the card on. */
  cardUrl?: string | null;
};

const GREEN = "var(--color-heritage-green, #01963c)";
const STONE = "var(--color-stone, #c4b9a3)";
const STONE_LIGHT = "var(--color-stone-light, #ede8df)";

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
  // If the card image fails to load the page simply works without it.
  const [cardFailed, setCardFailed] = useState(false);
  const cardUrl = props.cardUrl && !cardFailed ? props.cardUrl : null;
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
  // Arabic must not use letter spacing or uppercase: it breaks letter joining.
  const label = ar ? "" : "uppercase tracking-[0.12em]";
  const recorded = saved ? formatRecorded(saved.respondedAt, props.language) : "";

  const answerBtn = "min-h-14 w-full rounded-xl border-2 px-3 py-3 text-base font-medium leading-tight transition-colors disabled:opacity-60 " + label;
  const pillBtn = "min-h-12 rounded-full border px-6 py-3 text-sm transition-colors disabled:opacity-50 " + label;

  return (
    <main
      dir={ar ? "rtl" : "ltr"}
      lang={ar ? "ar" : "en"}
      className="min-h-screen px-3 py-4 sm:px-4 sm:py-12"
      style={{ background: "var(--color-parchment, #f7f3eb)", color: "var(--color-black, #0a0a0a)" }}
    >
      <div className="mx-auto w-full max-w-md">
        <p className={`mb-3 text-center text-xs sm:mb-6 ${ar ? "" : "uppercase tracking-[0.3em]"}`} style={{ color: GREEN }}>
          {t.brand}
        </p>

        <section className="rounded-md bg-white/80 p-4 shadow-sm sm:p-8" style={{ border: `1px solid ${STONE_LIGHT}` }}>
          {cardUrl && (
            <figure className="mb-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cardUrl}
                alt={t.cardAlt}
                className="mx-auto block h-auto w-full rounded-md shadow-sm"
                // The card plus the two answer buttons should fit a phone screen.
                style={{ maxHeight: "55vh", objectFit: "contain" }}
                loading="eager"
                decoding="async"
                onError={() => setCardFailed(true)}
              />
            </figure>
          )}

          {/* The answer comes first, directly under the card. */}
          <div className="mb-5">
            {busy === "auto" && (
              <p className="text-center text-base" role="status" aria-live="polite">
                {t.recording}
              </p>
            )}

            {showButtons && (
              <div>
                <p className="mb-3 text-center text-sm">{t.question}</p>
                <div className="grid grid-cols-2 gap-3">
                  {(["YES", "NO"] as const).map((a) => {
                    const current = saved?.rsvp === a;
                    const filled = a === "YES";
                    return (
                      <button
                        key={a}
                        type="button"
                        aria-pressed={current}
                        disabled={busy !== null}
                        onClick={() => void record(a, { kind: a })}
                        className={answerBtn}
                        style={{
                          borderColor: filled || current ? GREEN : STONE,
                          background: filled ? GREEN : "transparent",
                          color: filled ? "#fff" : "inherit",
                        }}
                      >
                        {busy === a ? t.sending : a === "YES" ? t.yes : t.no}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {showConfirmation && saved && (
              <div role="status" aria-live="polite">
                <p className="text-base" style={{ color: GREEN }}>
                  {saved.rsvp === "YES" ? t.thanksYes : t.thanksNo}
                </p>
                {recorded && (
                  <p className="mt-1 text-xs opacity-70" suppressHydrationWarning>
                    {t.recordedAt(recorded)}
                  </p>
                )}
                {saved.fromLink && !props.closed && (
                  <p className="mt-2 text-xs opacity-80">
                    {t.mistake}{" "}
                    <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-4" style={{ color: GREEN }}>
                      {t.change}
                    </button>
                  </p>
                )}

                {!props.closed && (
                  <div className="mt-4 rounded-md p-3" style={{ background: "rgba(255,255,255,0.6)", border: `1px solid ${STONE_LIGHT}` }}>
                    {saved.rsvp === "YES" && (
                      <div>
                        <label htmlFor="party" className="mb-1 block text-sm">
                          {t.party}
                        </label>
                        <select
                          id="party"
                          value={partySize}
                          onChange={(e) => {
                            setPartySize(Number(e.target.value));
                            setDetailsSaved(false);
                          }}
                          className="min-h-12 w-full rounded-md border bg-white px-3 text-base"
                          style={{ borderColor: STONE }}
                        >
                          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className={saved.rsvp === "YES" ? "mt-4" : ""}>
                      <label htmlFor="note" className="mb-1 block text-sm">
                        {t.note}
                      </label>
                      <textarea
                        id="note"
                        value={note}
                        maxLength={300}
                        rows={2}
                        placeholder={t.notePlaceholder}
                        onChange={(e) => {
                          setNote(e.target.value);
                          setDetailsSaved(false);
                        }}
                        className="w-full rounded-md border bg-white px-3 py-2 text-base"
                        style={{ borderColor: STONE }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={busy !== null || (detailsSaved && partySize === saved.partySize && note === saved.note)}
                        onClick={() => void record(saved.rsvp, { kind: "details", partySize, note })}
                        className={`${pillBtn} text-white`}
                        style={{ background: GREEN, borderColor: GREEN }}
                      >
                        {busy === "details" ? t.saving : t.save}
                      </button>
                      {detailsSaved && partySize === saved.partySize && note === saved.note && (
                        <span className="text-sm" style={{ color: GREEN }}>
                          {t.savedDetails}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {!saved.fromLink && !props.closed && (
                  <button type="button" onClick={() => setEditing(true)} className={`${pillBtn} mt-4`} style={{ borderColor: STONE }}>
                    {t.change}
                  </button>
                )}
              </div>
            )}

            {props.closed && (
              <p className="mt-2 text-sm opacity-80" role="status">
                {t.closed}
              </p>
            )}

            {message && (
              <p className="mt-3 text-sm text-red-700" role="alert">
                {message}
              </p>
            )}

            {cardUrl && (
              <p className="mt-4 text-center">
                <a href={cardUrl} download="invitation.jpg" className="text-sm underline underline-offset-4" style={{ color: GREEN }}>
                  {t.saveCard}
                </a>
              </p>
            )}
          </div>

          <hr className="my-5" style={{ borderColor: STONE_LIGHT }} />

          <p className="text-base">{t.hello(props.firstName)}</p>
          <p className="mt-1 text-sm opacity-70">{t.invited}</p>
          <h1 className="mt-3 text-3xl leading-tight sm:text-4xl" style={{ fontFamily: ar ? "inherit" : "Georgia, 'Times New Roman', serif", fontWeight: 400 }}>
            {props.eventTitle}
          </h1>

          <dl className="mt-5 space-y-3 text-sm">
            {props.eventDate && (
              <div>
                <dt className="text-xs opacity-60">{t.date}</dt>
                <dd className="mt-0.5">{props.eventDate}</dd>
              </div>
            )}
            {props.eventLocation && (
              <div>
                <dt className="text-xs opacity-60">{t.location}</dt>
                <dd className="mt-0.5">{props.eventLocation}</dd>
              </div>
            )}
          </dl>
          {props.eventDescription && <p className="mt-5 whitespace-pre-line text-sm leading-relaxed opacity-80">{props.eventDescription}</p>}
        </section>
      </div>
    </main>
  );
}
