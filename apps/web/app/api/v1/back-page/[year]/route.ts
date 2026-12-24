import { z } from "zod";
import { backPageQuerySchema } from "@feed/shared/api";
import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { backPage } from "@/lib/server/reading";

export const dynamic = "force-dynamic";

export const GET = api<{ year: string }>(async (req, { year }) => {
  const caller = await authenticate(req);
  const { today } = backPageQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  return json(
    await backPage(caller, z.coerce.number().int().min(1000).max(9999).parse(year), today),
  );
});
