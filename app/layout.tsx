import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ATS GSM Observatory — HAICK 2026",
  description: "Explore recorded GSM signal drops, report coverage, and forecasts.",
  icons: { icon: "data:," },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="/static/vendor/leaflet.css" />
        <link rel="preload" href="/static/vendor/newsreader.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/static/vendor/geist-mono.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
