import { authenticate } from "@/lib/server/auth";
import { connection } from "@/lib/server/connection";
import { api, json, limit } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await authenticate(req);
  limit(req, "connection", 60);
  return json(await connection());
});
