import type { Session } from "@feed/shared/api";
import { browserSession, clearSessionCookies, setSessionCookies } from "@/lib/server/auth";
import { requireConfig } from "@/lib/server/config";
import { DEVICE_COOKIE } from "@/lib/server/cookies";
import { api, ApiError, json, limit } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  limit(req, "session", 120);
  try {
    const { session, key, renewed } = await browserSession(req);
    const config = requireConfig();
    const answer: Session = {
      access_token: session.accessToken,
      expires_at: session.expiresAt,
      user_id: config.ownerUserId,
      device_id: req.cookies.get(DEVICE_COOKIE)?.value ?? null,
      supabase_url: config.supabaseUrl,
      anon_key: config.supabaseAnonKey,
    };
    // The cookie is the same for as long as the browser is signed in; it is only told to keep it.
    return renewed ? setSessionCookies(req, json(answer), key) : json(answer);
  } catch (err) {
    if (!(err instanceof ApiError && err.code === "unauthorized")) throw err;
    // The session is over: the cookie goes, so that pages lead to the sign-in screen.
    return clearSessionCookies(
      json({ error: { code: err.code, message: err.message } }, { status: 401 }),
    );
  }
});
