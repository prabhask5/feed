import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { listPlaces } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  return json({ places: await listPlaces(caller) });
});
