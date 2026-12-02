import { NextResponse } from "next/server";
import { exportZip } from "@/lib/server/archive";
import { authenticate } from "@/lib/server/auth";
import { api, limit } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** The whole journal is read for each one: a few a minute is plenty. */
const EXPORTS_PER_MINUTE = 6;

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  limit(req, "export", EXPORTS_PER_MINUTE);
  const file = await exportZip(caller);
  return new NextResponse(file, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="feed-${new Date().toISOString().slice(0, 10)}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
