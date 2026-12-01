import { NextResponse } from "next/server";
import { summarizeHealth } from "@feed/shared/health";
import { demoOnly } from "@/lib/server/mode";

export const dynamic = "force-dynamic";

/** Liveness for Docker, Dokploy and an uptime monitor watching for the word `ok`. */
export function GET() {
  const health = summarizeHealth(demoOnly() ? "demo" : "journal", {});
  return NextResponse.json(health, { headers: { "Cache-Control": "no-store" } });
}
