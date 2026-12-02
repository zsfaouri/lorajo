"use client";

import { useMemo, useState } from "react";
import type { FormEvent } from "react";

import type { JoinTexts } from "@/lib/site-text-keys";
import type { LocaleCode } from "@/types/cms";

type Props = {
  locale: LocaleCode;
  /** Site texts, group "Join us form". */
  texts: JoinTexts;
};

type FormState = {
  name: string;
  birthYear: string;
  postalAddress: string;
  mobile: string;
  email: string;
  website: string;
  profession: string;
  hobbies: string;
  relationToJabalLuweibdeh: string;
  applicationYear: string;
  recommendationOneName: string;
  recommendationTwoName: string;
  membershipType: "supporting" | "honorary" | "full";
};

const currentYear = String(new Date().getFullYear());

const initialState: FormState = {
  name: "",
  birthYear: "",
  postalAddress: "",
  mobile: "",
  email: "",
  website: "",
  profession: "",
  hobbies: "",
  relationToJabalLuweibdeh: "",
  applicationYear: currentYear,
  recommendationOneName: "",
  recommendationTwoName: "",
  membershipType: "full",
};

function updateField<K extends keyof FormState>(state: FormState, key: K, value: FormState[K]) {
  return { ...state, [key]: value };
}

export function JoinUsPage({ locale, texts }: Props) {
  const [form, setForm] = useState<FormState>(initialState);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const isArabic = locale === "ar";

  const membershipOptions = useMemo(
    () => [
      { value: "full" as const, label: texts["join.option.full"], ar: texts["join.option.fullSecond"] },
      { value: "honorary" as const, label: texts["join.option.honorary"], ar: texts["join.option.honorarySecond"] },
      { value: "supporting" as const, label: texts["join.option.supporting"], ar: texts["join.option.supportingSecond"] },
    ],
    [texts],
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("sending");
    setMessage("");

    const response = await fetch("/api/join-us", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const result = await response.json();

    if (!response.ok) {
      setStatus("error");
      // The two fixed server messages are editable site texts; field validation details from the
      // server (for example an invalid email) are shown as sent.
      if (response.status === 429) setMessage(texts["join.errorRateLimit"]);
      else if (response.status === 503) setMessage(texts["join.errorUnavailable"]);
      else setMessage(result.error ?? texts["join.error"]);
      return;
    }

    setStatus("sent");
    setMessage(texts["join.success"]);
    setForm(initialState);
  }

  return (
    <main className="lora-join" dir={isArabic ? "rtl" : "ltr"}>
      <section className="lora-join__hero">
        <p className="lora-merged-eyebrow">{texts["join.eyebrow"]}</p>
        <h1>{texts["join.title"]}</h1>
        <p>{texts["join.subtitle"]}</p>
      </section>

      <form className="lora-join__form" onSubmit={submit}>
        <section className="lora-join__panel">
          <div className="lora-join__section-head">
            <span>{texts["join.s1.number"]}</span>
            <div>
              <h2>{texts["join.s1.title"]}</h2>
              <p>{texts["join.s1.subtitle"]}</p>
            </div>
          </div>

          <div className="lora-join__grid">
            <label>
              <span>{texts["join.field.name"]}</span>
              <input required value={form.name} onChange={(event) => setForm(updateField(form, "name", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.birthYear"]}</span>
              <input required inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder={texts["join.yearPlaceholder"]} value={form.birthYear} onChange={(event) => setForm(updateField(form, "birthYear", event.target.value.replace(/\D/g, "").slice(0, 4)))} />
            </label>
            <label className="lora-join__wide">
              <span>{texts["join.field.postalAddress"]}</span>
              <input required value={form.postalAddress} onChange={(event) => setForm(updateField(form, "postalAddress", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.mobile"]}</span>
              <input required type="tel" value={form.mobile} onChange={(event) => setForm(updateField(form, "mobile", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.email"]}</span>
              <input required type="email" value={form.email} onChange={(event) => setForm(updateField(form, "email", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.website"]}</span>
              <input value={form.website} onChange={(event) => setForm(updateField(form, "website", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.profession"]}</span>
              <input value={form.profession} onChange={(event) => setForm(updateField(form, "profession", event.target.value))} />
            </label>
            <label className="lora-join__wide">
              <span>{texts["join.field.hobbies"]}</span>
              <textarea value={form.hobbies} onChange={(event) => setForm(updateField(form, "hobbies", event.target.value))} />
            </label>
            <label className="lora-join__wide">
              <span>{texts["join.field.relation"]}</span>
              <textarea required value={form.relationToJabalLuweibdeh} onChange={(event) => setForm(updateField(form, "relationToJabalLuweibdeh", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.applicationYear"]}</span>
              <input required inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder={texts["join.yearPlaceholder"]} value={form.applicationYear} onChange={(event) => setForm(updateField(form, "applicationYear", event.target.value.replace(/\D/g, "").slice(0, 4)))} />
            </label>
          </div>
        </section>

        <section className="lora-join__panel">
          <div className="lora-join__section-head">
            <span>{texts["join.s2.number"]}</span>
            <div>
              <h2>{texts["join.s2.title"]}</h2>
              <p>{texts["join.s2.subtitle"]}</p>
            </div>
          </div>

          <div className="lora-join__grid">
            <label>
              <span>{texts["join.field.recommendationOne"]}</span>
              <input value={form.recommendationOneName} onChange={(event) => setForm(updateField(form, "recommendationOneName", event.target.value))} />
            </label>
            <label>
              <span>{texts["join.field.recommendationTwo"]}</span>
              <input value={form.recommendationTwoName} onChange={(event) => setForm(updateField(form, "recommendationTwoName", event.target.value))} />
            </label>
          </div>
        </section>

        <section className="lora-join__panel">
          <div className="lora-join__section-head">
            <span>{texts["join.s3.number"]}</span>
            <div>
              <h2>{texts["join.s3.title"]}</h2>
              <p>{texts["join.s3.subtitle"]}</p>
            </div>
          </div>

          <div className="lora-join__choices">
            {membershipOptions.map((option) => (
              <label key={option.value}>
                <input type="radio" name="membershipType" value={option.value} checked={form.membershipType === option.value} onChange={() => setForm(updateField(form, "membershipType", option.value))} />
                <span>{option.label}</span>
                <em>{option.ar}</em>
              </label>
            ))}
          </div>
        </section>

        <div className="lora-join__submit">
          <button type="submit" disabled={status === "sending"}>{status === "sending" ? texts["join.sending"] : texts["join.submit"]}</button>
          {message ? <p className={status === "error" ? "is-error" : ""}>{message}</p> : null}
        </div>
      </form>
    </main>
  );
}
