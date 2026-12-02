import { NextResponse } from "next/server";
import { authenticate } from "@/lib/server/auth";
import { api } from "@/lib/server/http";
import { mapFile } from "@/lib/server/meaning";

export const dynamic = "force-dynamic";

/**
 * The sheet of the constellation (spec 14), for a device to fetch once and keep. Each thought
 * is 22 bytes: its id (16), x and y from -1 to 1 as little-endian int16, and its day counted
 * from 1970-01-01 as a little-endian uint16. `X-Feed-Map` says when the sheet was laid out.
 */
export const GET = api(async (req) => {
  const file = await mapFile(await authenticate(req));
  return new NextResponse(file.bytes as BodyInit, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Feed-Map": file.fittedAt ?? "",
      "X-Feed-Map-Count": String(file.count),
    },
  });
});
