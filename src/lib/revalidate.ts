import { revalidatePath } from "next/cache";

/**
 * Called after every admin save that can change the public site.
 *
 * The public pages are rendered per request today (`force-dynamic` plus `noStore`), so a save is
 * already visible on the next page load. Revalidating the whole tree as well keeps that true if a
 * page is ever switched to cached rendering, and clears the client router cache for the admin's
 * own browser. Never throws: a save must not fail because of cache bookkeeping.
 */
export function revalidatePublicContent() {
  try {
    revalidatePath("/", "layout");
  } catch {
    // Outside a request scope (scripts, tests without the Next runtime): nothing to revalidate.
  }
}
