import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { paperOf } from "@feed/ui-tokens/papers";
import "@feed/ui-tokens/css/papers.css";
import "@/components/edition/name.css";
import "@/components/edition/edition.css";
import {
  HOME_ICON,
  SCREENS,
  splashFile,
  splashMedia,
  tabIcon,
  tabMedia,
  THEMES,
} from "@/lib/pwa/screens";
import { FIRST, FIRST_STYLE, LAUNCH_SCRIPT } from "@/lib/pwa/launch";
import { UPRIGHT_SCRIPT } from "@/lib/pwa/upright";
import { THEME_SCRIPT } from "@/lib/client/theme";

export const metadata: Metadata = {
  title: "Feed",
  description: "A newspaper of your passing thoughts.",
  robots: { index: false, follow: false },
  icons: {
    icon: THEMES.map((theme) => ({
      url: `/demo${tabIcon(theme)}`,
      media: tabMedia(theme),
      sizes: "64x64",
      type: "image/png",
    })),
    apple: [{ url: `/demo${HOME_ICON}`, sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    // (Its name there, and its manifest, are added by the page: see `DEMO_SCRIPT`.)
    statusBarStyle: "default",
    // A launch image for every iPhone and iPad screen, by day and by night.
    startupImage: SCREENS.flatMap(([width, height, density]) =>
      THEMES.map((theme) => ({
        url: `/demo${splashFile(width, height, density, theme)}`,
        media: splashMedia(width, height, density, theme),
      })),
    ),
  },
  // Next writes only the newer name, `mobile-web-app-capable`, and without this one iOS never asks for a launch image.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  // Before the styles are there: without it Safari's empty page is white at night too, and flashes at the start.
  colorScheme: "light dark",
  // Until the page says what paper it is on.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: paperOf(0, "day").paper },
    { media: "(prefers-color-scheme: dark)", color: paperOf(0, "night").paper },
  ],
};

/** The faces the first page is set in, fetched with it. The one for stories comes with the paper. */
const FACES = ["gloock-400-normal", "libre-franklin-wght-normal"];

export default function RootLayout({ children }: { children: ReactNode }) {
  for (const face of FACES)
    preload(`/demo/fonts/${face}.woff2`, {
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    });
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="press paper-0" suppressHydrationWarning>
        <i className="first" aria-hidden="true" style={FIRST_STYLE}>
          {FIRST}
        </i>
        {/* Before anything is painted: the owner's theme, if it is not the system's. */}
        <script
          dangerouslySetInnerHTML={{ __html: `${THEME_SCRIPT};${LAUNCH_SCRIPT};${UPRIGHT_SCRIPT}` }}
        />
        {children}
      </body>
    </html>
  );
}
