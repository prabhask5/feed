import { todayQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { onThisDay } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  const { date } = todayQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  return json({ years: await onThisDay(caller, date) });
});
