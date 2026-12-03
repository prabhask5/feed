import { clockQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { clock } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  const { q } = clockQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  return json(await clock(caller, q));
});
