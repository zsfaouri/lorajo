import { redirect } from "next/navigation";

import { MERGED_INTO_WHO_WE_ARE, MERGED_PAGE_SLUG } from "@/lib/content-schema";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * "Edit this page" helper: /admin/edit?path=/en/photo-gallery opens the editor of the page behind
 * a public address. Only fixed internal targets are ever used for the redirect.
 */
export default async function EditRedirectPage({ searchParams }: { searchParams: Promise<{ path?: string | string[] }> }) {
  const raw = (await searchParams).path;
  const path = typeof raw === "string" ? raw : "";
  const match = /^\/(en|ar)(?:\/([a-z0-9][a-z0-9-]{0,80}))?\/?$/.exec(path);
  if (!match) redirect("/admin/pages");

  const locale = match[1] === "ar" ? "AR" : "EN";
  let slug = match[2] ?? "home";
  if (slug === "join-us") redirect(`/admin/site-texts?group=${encodeURIComponent("Join us form")}`);
  if ((MERGED_INTO_WHO_WE_ARE as readonly string[]).includes(slug)) slug = MERGED_PAGE_SLUG;

  let id: string | null = null;
  try {
    const page = await getPrisma()?.page.findUnique({ where: { locale_slug: { locale, slug } }, select: { id: true } });
    id = page?.id ?? null;
  } catch {
    id = null;
  }
  redirect(id ? `/admin/pages/${id}` : "/admin/pages");
}
