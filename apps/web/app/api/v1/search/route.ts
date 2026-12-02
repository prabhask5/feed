import { searchQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { search } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  const asked = searchQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  return json(await search(caller, { ...asked, when: asked.when === "true" }));
});
