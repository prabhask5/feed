import { authenticate, listDevices } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const caller = await authenticate(req);
  return json({ devices: await listDevices(req, caller) });
});
