import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { paper } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api<{ day: string }>(async (req, { day }) => {
  const caller = await authenticate(req);
  return json(await paper(caller, z.iso.date().parse(day)));
});
