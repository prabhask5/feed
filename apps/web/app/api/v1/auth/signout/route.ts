import {
  clearSessionCookies,
  proven,
  revokeToken,
  signOut,
  signOutBearer,
} from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { askAgain } from "@/lib/server/live";

export const POST = api(async (req) => {
  // A client that keeps its own tokens says which session by sending it; a browser's is in its cookie.
  if (req.headers.has("authorization")) {
    const { caller } = await proven(req);
    // An app is signed in by its token: that is stopped.
    if (caller.tokenId) await revokeToken(req, caller.tokenId);
    else await signOutBearer(req, caller);
    askAgain();
    return json({ ok: true as const });
  }
  await signOut(req);
  return clearSessionCookies(json({ ok: true as const }));
});
