import { authenticate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { vapidKeys } from "@/lib/server/push";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await authenticate(req);
  return json({ key: vapidKeys().publicKey });
});
