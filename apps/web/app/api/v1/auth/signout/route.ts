import { authenticateOwner, clearSessionCookies, signOut, signOutBearer } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { askAgain } from "@/lib/server/live";

export const POST = api(async (req) => {
  // A client that keeps its own tokens says which session by sending it; a browser's is in its cookie.
  if (req.headers.has("authorization")) {
    await signOutBearer(req, await authenticateOwner(req));
    askAgain();
    return json({ ok: true as const });
  }
  await signOut(req);
  return clearSessionCookies(json({ ok: true as const }));
});
