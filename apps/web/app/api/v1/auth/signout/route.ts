import { clearSessionCookies, signOut } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";

export const POST = api(async (req) => {
  await signOut(req);
  return clearSessionCookies(json({ ok: true as const }));
});
