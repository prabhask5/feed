import { z } from "zod";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { almanacYear } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api<{ year: string }>(async (req, { year }) => {
  const caller = await authenticate(req);
  return json(await almanacYear(caller, z.coerce.number().int().min(1900).max(2200).parse(year)));
});
