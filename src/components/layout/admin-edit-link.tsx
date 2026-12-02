import { cookies } from "next/headers";

import { AdminEditButton } from "@/components/layout/admin-edit-button";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

/**
 * A small floating "Edit this page" button, rendered ONLY when the request carries a valid admin
 * session cookie. Visitors get no markup at all, so the public HTML is unchanged for them. The
 * public pages are rendered per request (never cached), so an admin's button can not leak into a
 * visitor's page. Any failure simply hides the button.
 */
export async function AdminEditLink() {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const session = await verifySessionToken(token);
    if (!session) return null;
  } catch {
    return null;
  }
  return <AdminEditButton />;
}
