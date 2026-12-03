import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { tokens } from "@feed/ui-tokens";
import "@feed/ui-tokens/css/tokens.css";
import "./globals.css";
import "@/components/paper/paper.css";
import "./sketchbook.css";
import "./interface.css";
import { Pwa } from "@/components/pwa/pwa";
import { SCREENS, splashFile, splashMedia, THEMES } from "@/lib/pwa/screens";
import { THEME_SCRIPT } from "@/lib/client/theme";

export const metadata: Metadata = {
  title: "Feed",
  description: "A journal of passing thoughts, kept for a lifetime.",
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "Feed",
    statusBarStyle: "default",
    // A launch image for every iPhone and iPad screen, by day and by night.
    startupImage: SCREENS.flatMap(([width, height, density]) =>
      THEMES.map((theme) => ({
        url: splashFile(width, height, density, theme),
        media: splashMedia(width, height, density, theme),
      })),
    ),
  },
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
    <html lang="en" suppressHydrationWarning>
      <body>
        {/* Before anything is painted: the owner's theme, if it is not the system's. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {children}
        <Pwa />
      </body>
    </html>
  );
}
