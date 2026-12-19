import type { Metadata } from "next";

import "./globals.css";
import "./listing-fonts.css";

const SITE_URL = "https://eladoingatlan.szcenario.hu";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Az oldal szünetel",
    template: "%s · eladoingatlan.szcenario.hu",
  },
  description: "Az oldal szünetel.",
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/hirdetes/favicon.ico", sizes: "any" },
      { url: "/hirdetes/favicon-16.png", type: "image/png", sizes: "16x16" },
      { url: "/hirdetes/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/hirdetes/favicon-48.png", type: "image/png", sizes: "48x48" },
      { url: "/hirdetes/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/hirdetes/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    locale: "hu_HU",
    url: SITE_URL,
    siteName: "eladoingatlan.szcenario.hu",
    title: "Az oldal szünetel",
    description: "Az oldal szünetel.",
  },
  twitter: {
    card: "summary",
    title: "Az oldal szünetel",
    description: "Az oldal szünetel.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hu">
      <head>
        <meta name="theme-color" content="#14221b" />
      </head>
      <body className="listing-root antialiased">{children}</body>
    </html>
  );
}
