import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: ["@feed/shared", "@feed/paper"],
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  // Agent context for this repository is the root CLAUDE.md; `next dev` must not write its own file.
  agentRules: false,
};

export default nextConfig;
