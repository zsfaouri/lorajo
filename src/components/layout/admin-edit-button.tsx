"use client";

import { usePathname } from "next/navigation";

/** Fixed in the corner (out of the page flow, so it never moves the layout). Admin only. */
export function AdminEditButton() {
  const pathname = usePathname() || "/";
  return (
    <a
      href={`/admin/edit?path=${encodeURIComponent(pathname)}`}
      dir="ltr"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 2147483000,
        padding: "10px 16px",
        borderRadius: 999,
        background: "#0f172a",
        color: "#ffffff",
        fontFamily: "system-ui, sans-serif",
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1,
        textDecoration: "none",
        boxShadow: "0 6px 20px rgba(0,0,0,0.35)",
      }}
    >
      Edit this page
    </a>
  );
}
