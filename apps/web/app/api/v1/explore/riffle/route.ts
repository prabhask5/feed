import { riffleQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { riffle } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  const { seed, date } = riffleQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  return json({ thought: await riffle(caller, seed, date) });
});
