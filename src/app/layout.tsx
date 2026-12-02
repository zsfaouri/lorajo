import type { Metadata, Viewport } from "next";

import "./globals.css";

import { getActiveTheme } from "@/lib/cms-data";
import { absoluteUrl, defaultOgImage, organizationName, siteUrl } from "@/lib/seo";
import { getSiteTexts } from "@/lib/site-text-server";
import { themeToStyle } from "@/lib/theme";

/** Site-wide metadata defaults. The titles and descriptions are site texts (group "SEO", English values). */
export async function generateMetadata(): Promise<Metadata> {
  const texts = await getSiteTexts("en");
  const siteName = texts["seo.siteName"];
  const defaultSeoTitle = texts["seo.defaultTitle"];
  const defaultSeoDescription = texts["seo.defaultDescription"];
  return {
    metadataBase: new URL(siteUrl()),
    applicationName: siteName,
    title: {
      default: defaultSeoTitle,
      template: `%s | ${siteName}`,
    },
    description: defaultSeoDescription,
    keywords: [
      "LORA",
      "L.O.R.A",
      "Luweibdeh",
      "Luweibdeh old residents association",
      "Jabal Al-Luweibdeh",
      "Amman heritage",
      "Jordan heritage",
      "old residents association",
      "cultural heritage",
      "historic preservation",
    ],
    authors: [{ name: organizationName }],
    creator: organizationName,
    publisher: organizationName,
    category: "community organization",
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    alternates: {
      canonical: "/en",
      languages: {
        en: "/en",
        ar: "/ar",
        "x-default": "/en",
      },
    },
    icons: {
      icon: [
        { url: "/lora/brand/lora-logo.png", type: "image/png", sizes: "512x512" },
        { url: "/favicon.ico" },
      ],
      shortcut: "/lora/brand/lora-logo.png",
      apple: "/lora/brand/lora-logo.png",
    },
    openGraph: {
      title: defaultSeoTitle,
      description: defaultSeoDescription,
      url: "/en",
      siteName,
      images: [
        {
          url: absoluteUrl(defaultOgImage),
          width: 1200,
          height: 630,
          alt: texts["seo.ogImageAlt"],
        },
      ],
      locale: "en_US",
      alternateLocale: ["ar_JO"],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: defaultSeoTitle,
      description: defaultSeoDescription,
      images: [absoluteUrl(defaultOgImage)],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#01963c",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const theme = await getActiveTheme();

  return (
    <html lang="en" className="h-full" style={themeToStyle(theme)} suppressHydrationWarning>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
