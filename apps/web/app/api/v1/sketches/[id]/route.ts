import { NextResponse } from "next/server";
import { z } from "zod";
import { decodeSketch, drawing } from "@feed/ink";
import { sketchSvg } from "@feed/shared/archive/export";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { readSketch } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  const format = z.enum(["json", "svg"]).parse(req.nextUrl.searchParams.get("format") ?? "json");
  const sketch = await readSketch(caller, z.uuid().parse(id));
  if (format === "json") return json(sketch);
  return new NextResponse(sketchSvg(drawing(decodeSketch(sketch.data))), {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store" },
  });
});
