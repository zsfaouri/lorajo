import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin/", "/api/admin/", "/api/auth/", "/api/uploads/", "/rsvp/", "/api/rsvp/", "/api/invite-card/", "/api/whatsapp/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
