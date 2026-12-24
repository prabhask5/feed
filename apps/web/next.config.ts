import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: [
    "@feed/shared",
    "@feed/paper",
    "@feed/press",
    "@feed/db",
    "@feed/local",
    "@feed/ink",
  ],
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  // Agent context for this repository is the root CLAUDE.md; `next dev` must not write its own file.
  agentRules: false,
  // Loaded from node_modules, not bundled: it looks for an optional native companion.
  // And the embedding runtime (spec 14) is a native library, loaded only when meaning is on.
  serverExternalPackages: ["pg", "onnxruntime-node"],
  // The runtime ships its library for every system; a server is never Windows.
  outputFileTracingExcludes: { "*": ["**/onnxruntime-node/bin/**/win32/**"] },
  // On every answer, files included. The Content-Security-Policy names the owner's Supabase,
  // which is only known when the server runs, so the proxy adds it (proxy.ts).
  async headers() {
    return [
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
