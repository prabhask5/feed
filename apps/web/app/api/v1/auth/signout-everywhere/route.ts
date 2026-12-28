import { authenticateOwner, clearSessionCookies, signOutEverywhere } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";

export const POST = api(async (req) => {
  const caller = await authenticateOwner(req);
  await signOutEverywhere(req, caller.token);
  return clearSessionCookies(json({ ok: true as const }));
});
