"use client";

import { useState } from "react";

type Language = "EN" | "AR";
type Answer = "YES" | "NO";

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
    party: "Number of guests, including you",
    note: "Note (optional)",
    notePlaceholder: "Anything you would like us to know",
    submit: "Confirm",
    sending: "Sending...",
    thanksYes: "Thank you. We have recorded your attendance.",
    thanksNo: "Thank you for letting us know. We have recorded your apology.",
    guests: (n: number) => (n === 1 ? "1 guest" : `${n} guests`),
    change: "Change my answer",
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
    party: "عدد الأشخاص بمن فيهم أنتم",
    note: "ملاحظة (اختياري)",
    notePlaceholder: "أي أمر ترغبون في إبلاغنا به",
    submit: "تأكيد",
    sending: "جارٍ الإرسال...",
    thanksYes: "شكراً لكم. تم تسجيل حضوركم.",
    thanksNo: "شكراً لإبلاغنا. تم تسجيل اعتذاركم.",
    guests: (n: number) => `عدد الحضور: ${n}`,
    change: "تغيير إجابتي",
    closed: "تم إغلاق باب الردود على هذه الدعوة. يرجى التواصل مع الجمعية لإجراء أي تعديل.",
    errorGeneric: "تعذر إرسال إجابتكم. يرجى المحاولة مرة أخرى.",
    errorRate: "محاولات كثيرة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.",
    cardAlt: "بطاقة دعوتكم الشخصية",
    saveCard: "حفظ بطاقة الدعوة",
  },
} as const;

type Props = {
  token: string;
  language: Language;
  firstName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  eventDescription: string;
  closed: boolean;
  initial: { rsvp: "PENDING" | "YES" | "NO"; partySize: number; note: string };
  /** From ?response=YES or ?response=NO in the WhatsApp links: the button is selected, the guest still taps Confirm. */
  preselect?: Answer | null;
  /** Personalised card image (poster with the guest's name); null when no template has the card on. */
  cardUrl?: string | null;
};

export function RsvpForm(props: Props) {
  const t = COPY[props.language];
  const ar = props.language === "AR";
  const [saved, setSaved] = useState<{ rsvp: Answer; partySize: number } | null>(
    props.initial.rsvp === "PENDING" ? null : { rsvp: props.initial.rsvp, partySize: props.initial.partySize },
  );
  const wantsChange = Boolean(props.preselect && props.initial.rsvp !== "PENDING" && props.preselect !== props.initial.rsvp);
  const [editing, setEditing] = useState(wantsChange);
  const [choice, setChoice] = useState<Answer | null>(props.preselect ?? null);
  const [partySize, setPartySize] = useState(props.initial.partySize || 1);
  const [note, setNote] = useState(props.initial.note);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // If the card image fails to load the page simply works without it.
  const [cardFailed, setCardFailed] = useState(false);
  const cardUrl = props.cardUrl && !cardFailed ? props.cardUrl : null;

  async function submit() {
    if (!choice) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/rsvp/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: props.token, rsvp: choice, partySize: choice === "YES" ? partySize : undefined, note }),
      });
      if (res.status === 403) {
        setMessage(t.closed);
        return;
      }
      if (res.status === 429) {
        setMessage(t.errorRate);
        return;
      }
      if (!res.ok) {
        setMessage(t.errorGeneric);
        return;
      }
      setSaved({ rsvp: choice, partySize });
      setEditing(false);
    } catch {
      setMessage(t.errorGeneric);
    } finally {
      setBusy(false);
    }
  }

  const showForm = !props.closed && (!saved || editing);
  // Arabic must not use letter spacing or uppercase: it breaks letter joining.
  const label = ar ? "" : "uppercase tracking-[0.16em]";

  const btnBase =
    "min-h-12 rounded-full border px-6 py-3 text-sm transition-colors disabled:opacity-50 " + label;

  return (
    <main
      dir={ar ? "rtl" : "ltr"}
      lang={ar ? "ar" : "en"}
      className="min-h-screen px-4 py-10 sm:py-16"
      style={{ background: "var(--color-parchment, #f7f3eb)", color: "var(--color-black, #0a0a0a)" }}
    >
      <div className="mx-auto w-full max-w-md">
        <p className={`mb-8 text-center text-xs ${ar ? "" : "uppercase tracking-[0.3em]"}`} style={{ color: "var(--color-heritage-green, #01963c)" }}>
          {t.brand}
        </p>

        <section className="rounded-md bg-white/80 p-6 shadow-sm sm:p-8" style={{ border: "1px solid var(--color-stone-light, #ede8df)" }}>
          {cardUrl && (
            <figure className="mb-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cardUrl}
                alt={t.cardAlt}
                className="block w-full h-auto rounded-md shadow-sm"
                style={{ aspectRatio: "1004 / 1323", background: "var(--color-stone-light, #ede8df)" }}
                loading="eager"
                decoding="async"
                onError={() => setCardFailed(true)}
              />
              <figcaption className="mt-2 text-center">
                <a href={cardUrl} download="invitation.jpg" className="text-sm underline underline-offset-4" style={{ color: "var(--color-heritage-green, #01963c)" }}>
                  {t.saveCard}
                </a>
              </figcaption>
            </figure>
          )}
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

          <hr className="my-6" style={{ borderColor: "var(--color-stone-light, #ede8df)" }} />

          {saved && !editing && (
            <div role="status" aria-live="polite">
              <p className="text-base" style={{ color: "var(--color-heritage-green, #01963c)" }}>
                {saved.rsvp === "YES" ? t.thanksYes : t.thanksNo}
              </p>
              {saved.rsvp === "YES" && <p className="mt-1 text-sm opacity-70">{t.guests(saved.partySize)}</p>}
              {!props.closed && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(true);
                    setChoice(saved.rsvp);
                    setPartySize(saved.partySize);
                  }}
                  className={`${btnBase} mt-5`}
                  style={{ borderColor: "var(--color-stone, #c4b9a3)" }}
                >
                  {t.change}
                </button>
              )}
            </div>
          )}

          {props.closed && (
            <p className="mt-4 text-sm opacity-80" role="status">
              {t.closed}
            </p>
          )}

          {showForm && (
            <div>
              <p className="mb-3 text-sm">{t.question}</p>
              <div className="grid grid-cols-2 gap-3">
                {(["YES", "NO"] as const).map((a) => {
                  const active = choice === a;
                  return (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setChoice(a)}
                      className={btnBase}
                      style={{
                        borderColor: active ? "var(--color-heritage-green, #01963c)" : "var(--color-stone, #c4b9a3)",
                        background: active ? "var(--color-heritage-green, #01963c)" : "transparent",
                        color: active ? "#fff" : "inherit",
                      }}
                    >
                      {a === "YES" ? t.yes : t.no}
                    </button>
                  );
                })}
              </div>

              {choice === "YES" && (
                <div className="mt-5">
                  <label htmlFor="party" className="mb-1 block text-sm">
                    {t.party}
                  </label>
                  <select
                    id="party"
                    value={partySize}
                    onChange={(e) => setPartySize(Number(e.target.value))}
                    className="min-h-12 w-full rounded-md border bg-white px-3 text-base"
                    style={{ borderColor: "var(--color-stone, #c4b9a3)" }}
                  >
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {choice && (
                <>
                  <div className="mt-5">
                    <label htmlFor="note" className="mb-1 block text-sm">
                      {t.note}
                    </label>
                    <textarea
                      id="note"
                      value={note}
                      maxLength={300}
                      rows={3}
                      placeholder={t.notePlaceholder}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-md border bg-white px-3 py-2 text-base"
                      style={{ borderColor: "var(--color-stone, #c4b9a3)" }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={busy}
                    className={`${btnBase} mt-5 w-full text-white`}
                    style={{ background: "var(--color-heritage-green, #01963c)", borderColor: "var(--color-heritage-green, #01963c)" }}
                  >
                    {busy ? t.sending : t.submit}
                  </button>
                </>
              )}
              {message && (
                <p className="mt-4 text-sm text-red-700" role="alert">
                  {message}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
