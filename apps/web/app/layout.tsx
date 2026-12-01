import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { tokens } from "@feed/ui-tokens";
import "@feed/ui-tokens/css/tokens.css";
import "./globals.css";
import "@/components/paper/paper.css";
import "./sketchbook.css";

export const metadata: Metadata = {
  title: "Feed",
  description: "A journal of passing thoughts, kept for a lifetime.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: tokens.stocks.watercolour.day },
    { media: "(prefers-color-scheme: dark)", color: tokens.stocks.black.night },
  ],
};

/** The three faces, fetched with the page rather than when first used. */
const FACES = [
  "fraunces-400-normal",
  "shadows-into-light-400-normal",
  "barlow-condensed-500-normal",
];

export default function RootLayout({ children }: { children: ReactNode }) {
  for (const face of FACES) {
    preload(`/fonts/${face}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
