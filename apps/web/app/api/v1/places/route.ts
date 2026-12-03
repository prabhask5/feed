import { createPlaceRequestSchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { createPlace, listPlaces } from "@/lib/server/thoughts";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  return json({ places: await listPlaces(caller) });
});

export const POST = api(async (req) => {
  const caller = await authenticate(req);
  return json(await createPlace(caller, await body(req, createPlaceRequestSchema)), {
    status: 201,
  });
});
