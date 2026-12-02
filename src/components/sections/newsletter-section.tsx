"use client";

import { useState } from "react";

import { SectionFrame } from "@/components/sections/section-frame";
import { text } from "@/components/sections/section-content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { def } from "@/lib/content-schema";
import type { NewsletterTexts } from "@/lib/site-text-keys";
import type { CmsSection } from "@/types/cms";

export function NewsletterSection({ section, texts }: { section: CmsSection; texts: NewsletterTexts }) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("sending");
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/newsletter", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), name: form.get("name") }),
    });
    setStatus(response.ok ? "sent" : "error");
  }

  return (
    <SectionFrame section={section} className="bg-[var(--color-black)] text-white">
      <div className="mx-auto grid max-w-5xl gap-8 md:grid-cols-[1fr_1fr] md:items-end">
        <div>
          <p className="mb-5 text-xs uppercase tracking-[0.2em] text-[var(--color-heritage-green)]">{text(section.content, "kicker", def("newsletter_signup", "kicker"))}</p>
          <h2 className="text-[clamp(2rem,5vw,4.6rem)] font-[var(--font-heading-weight)] leading-none">
            {text(section.content, "title", def("newsletter_signup", "title"))}
          </h2>
          <p className="mt-6 max-w-lg text-base leading-7 text-white/60">{text(section.content, "body", def("newsletter_signup", "body"))}</p>
        </div>
        <form onSubmit={onSubmit} className="grid gap-3">
          <Input name="name" placeholder={texts["newsletter.namePlaceholder"]} className="border-white/20 bg-white/8 text-white placeholder:text-white/35" />
          <Input
            name="email"
            type="email"
            required
            placeholder={texts["newsletter.emailPlaceholder"]}
            className="border-white/20 bg-white/8 text-white placeholder:text-white/35"
          />
          <Button type="submit" variant="green" disabled={status === "sending"}>
            {status === "sent" ? texts["newsletter.subscribed"] : text(section.content, "buttonLabel", def("newsletter_signup", "buttonLabel"))}
          </Button>
          {status === "error" ? <p className="text-sm text-[var(--color-terracotta)]">{texts["newsletter.error"]}</p> : null}
        </form>
      </div>
    </SectionFrame>
  );
}
