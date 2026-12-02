import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { related } from "@/lib/server/meaning";

export const dynamic = "force-dynamic";

export const GET = api<{ id: string }>(async (req, { id }) => {
  const caller = await authenticate(req);
  const k = z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(8)
    .parse(req.nextUrl.searchParams.get("k") ?? undefined);
  return json({ near: await related(caller, z.uuid().parse(id), k) });
});
