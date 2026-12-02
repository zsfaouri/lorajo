"use client";

import Image from "next/image";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";

import { SectionFrame } from "@/components/sections/section-frame";
import { Input } from "@/components/ui/input";
import { def } from "@/lib/content-schema";
import { fillText } from "@/lib/site-text";
import type { ArchiveTexts } from "@/lib/site-text-keys";
import { cn } from "@/lib/utils";
import type { CmsSection, NeighborhoodArchiveItem } from "@/types/cms";

function ArchiveImage({ item }: { item: NeighborhoodArchiveItem }) {
  if (item.mediaType === "VIDEO") {
    return (
      <iframe
        src={item.src}
        title={item.name}
        className="h-full w-full border-0"
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
      />
    );
  }

  if (item.src.includes("supabase.co/storage/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.src} alt={item.name} className="h-full w-full object-cover" />;
  }

  return <Image src={item.src} alt={item.name} fill className="object-cover" sizes="(min-width: 1024px) 33vw, 100vw" />;
}

export function NeighborhoodArchiveSection({
  section,
  items,
  texts,
}: {
  section: CmsSection;
  items: NeighborhoodArchiveItem[];
  /** Site texts, group "Archive". */
  texts: ArchiveTexts;
}) {
  const [query, setQuery] = useState("");
  const title = typeof section.content.title === "string" ? section.content.title : def("neighborhood_archive", "title");
  const kicker = typeof section.content.kicker === "string" ? section.content.kicker : def("neighborhood_archive", "kicker");
  const subtitle =
    typeof section.content.subtitle === "string"
      ? section.content.subtitle
      : def("neighborhood_archive", "subtitle");

  const names = useMemo(() => [...new Set(items.map((item) => item.name).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [items]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((item) => `${item.name} ${item.text ?? ""} ${item.folder ?? ""}`.toLowerCase().includes(normalized));
  }, [items, query]);

  return (
    <SectionFrame section={section} className="bg-[var(--color-soft-white)] pt-32">
      <div className="mx-auto grid max-w-7xl gap-10">
        <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-end">
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-[var(--color-heritage-green)]">{kicker}</p>
            <h2 className="mt-5 text-[clamp(3.2rem,8vw,7.5rem)] font-[var(--font-heading-weight)] uppercase leading-[0.88]">
              {title}
            </h2>
          </div>
          <div className="grid gap-5">
            <p className="max-w-2xl text-lg leading-8 text-black/62">{subtitle}</p>
            <label className="relative block" aria-label={texts["archive.searchAria"]}>
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-black/38" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={texts["archive.searchPlaceholder"]}
                className="h-14 rounded-full border-black/15 bg-white pl-12 text-base shadow-sm"
              />
            </label>
          </div>
        </div>

        <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
          <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {names.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setQuery(name)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-2 text-sm transition-colors",
                  query === name ? "border-[var(--color-heritage-green)] bg-[var(--color-heritage-green)] text-white" : "border-black/10 bg-white text-black/62",
                )}
              >
                {name}
              </button>
            ))}
          </div>

          <aside className="hidden h-fit rounded-md border border-black/10 bg-white p-4 shadow-sm lg:block">
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <p className="text-sm font-medium text-black">{texts["archive.namesLibrary"]}</p>
              <span className="text-xs text-black/42">{names.length}</span>
            </div>
            <div className="mt-3 grid max-h-[420px] gap-1 overflow-auto">
              {names.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setQuery(name)}
                  className={cn(
                    "rounded-md px-3 py-2 text-left text-sm transition-colors",
                    query === name ? "bg-[var(--color-heritage-green)] text-white" : "text-black/62 hover:bg-black/[0.04] hover:text-black",
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
          </aside>

          <main className="grid gap-5">
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <p className="text-sm uppercase tracking-[0.16em] text-black/45">{texts["archive.records"]}</p>
              <span className="text-sm text-black/50">{fillText(texts["archive.shown"], { count: filtered.length })}</span>
            </div>

            {filtered.length === 0 ? (
              <div className="rounded-md border border-dashed border-black/15 bg-white p-10 text-center text-sm text-black/50">
                {texts["archive.noMatch"]}
              </div>
            ) : (
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {filtered.map((item) => (
                  <article key={item.id} className="overflow-hidden rounded-md border border-black/10 bg-white shadow-sm">
                    <div className="relative aspect-[4/3] bg-black">
                      <ArchiveImage item={item} />
                      <span className="absolute left-3 top-3 rounded-full bg-white/88 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-black">
                        {item.mediaType === "VIDEO" ? texts["archive.badgeVideo"] : texts["archive.badgePicture"]}
                      </span>
                      {item.folder ? (
                        <span className="absolute bottom-3 left-3 rounded-full bg-black/62 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-white">
                          {item.folder}
                        </span>
                      ) : null}
                    </div>
                    <div className="grid gap-2 p-4">
                      <h2 className="text-xl font-medium leading-tight text-black">{item.name}</h2>
                      {item.text ? <p className="text-sm leading-6 text-black/58">{item.text}</p> : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </main>
        </div>
      </div>
    </SectionFrame>
  );
}
