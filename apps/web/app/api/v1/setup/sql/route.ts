import { fullMigrationSql } from "@feed/db";
import { NextResponse } from "next/server";
import { guardSetup } from "@/lib/server/auth";
import { api } from "@/lib/server/http";

export const GET = api(async (req) => {
  await guardSetup(req, { tokens: true });
  return new NextResponse(fullMigrationSql(), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
});
