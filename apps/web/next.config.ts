import path from "node:path";
import type { NextConfig } from "next";
import { version } from "./package.json";

const nextConfig: NextConfig = {
  output: "standalone",
  // Read by lib/version.ts.
  env: { FEED_VERSION: version },
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: ["@feed/shared", "@feed/press", "@feed/db", "@feed/local", "@feed/ink"],
  poweredByHeader: false,
  reactStrictMode: true,
  // Everything that is open to anybody is under one path: the demo, and the files that every page is
  // made of. A gate in front of the app (Cloudflare Access and the like) leaves out `/demo` and `/api`.
  assetPrefix: "/demo",
  devIndicators: false,
  // Agent context for this repository is the root CLAUDE.md; `next dev` must not write its own file.
  agentRules: false,
  // Loaded from node_modules, not bundled: it looks for an optional native companion.
  serverExternalPackages: ["pg"],
  // Every address of the app is one page, which reads it on the device (lib/edition/address.ts).
  async rewrites() {
    const places = [
      "/paper/:day?",
      "/papers",
      "/t/:id",
      "/back/:year?",
      "/settings/:page?",
      "/new",
    ];
    const app = [
      ...["", "/demo"].flatMap((under) =>
        places.map((source) => ({ source: under + source, destination: "/" })),
      ),
      ...["/demo", "/demo/setup", "/demo/signin"].map((source) => ({ source, destination: "/" })),
      ...["/_next", "/workers", "/fonts", "/geo", "/icons", "/pictures", "/splash"].map(
        (files) => ({
          source: `/demo${files}/:path*`,
          destination: `${files}/:path*`,
        }),
      ),
      { source: "/demo/sw.js", destination: "/sw.js" },
      // The page to sign in on, for the service worker to keep (sw/sw.ts).
      { source: "/demo/door", destination: "/signin" },
    ];
    return {
      beforeFiles: [],
      afterFiles: app,
      // And so is every other: it is the app that says there is no such page. (What has a name with a
      // dot in it is asked for as a file.)
      fallback: [{ source: "/:address((?!api/|_next/)[^.]*)", destination: "/" }],
    };
  },
  // A file that is brought in through the API is up to twenty megabytes; behind the proxy a request is
  // cut at ten, without a word.
  experimental: { proxyClientMaxBodySize: "21mb" },
  // On every answer, files included. The Content-Security-Policy names the owner's Supabase,
  // which is only known when the server runs, so the proxy adds it (proxy.ts).
  async headers() {
    return [
      // It keeps the whole app, and not only what is under its own address.
      { source: "/demo/sw.js", headers: [{ key: "Service-Worker-Allowed", value: "/" }] },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(), microphone=(), payment=(), usb=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
