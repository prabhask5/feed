import { authenticate } from "@/lib/server/auth";
import { testConnection } from "@/lib/server/connection";
import { api, json, limit } from "@/lib/server/http";

export const POST = api(async (req) => {
  await authenticate(req);
  // Each is half a dozen requests to the owner's Supabase.
  limit(req, "connection-test", 20);
  return json(await testConnection());
});
