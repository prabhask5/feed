import { clearSessionCookies, proven, signOutEverywhere } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { askAgain } from "@/lib/server/live";

export const POST = api(async (req) => {
  const { caller } = await proven(req);
  await signOutEverywhere(req, caller.token);
  askAgain();
  const done = json({ ok: true as const });
  // An app with a token has no cookie, and goes on.
  return caller.via === "session" ? clearSessionCookies(done) : done;
});
