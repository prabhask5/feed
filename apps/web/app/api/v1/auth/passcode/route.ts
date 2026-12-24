import { type ClientSession, passcodeRequestSchema, type Session } from "@feed/shared/api";
import { setSessionCookies, signIn } from "@/lib/server/auth";
import { requireConfig } from "@/lib/server/config";
import { api, body, json } from "@/lib/server/http";

export const POST = api(async (req) => {
  const asked = await body(req, passcodeRequestSchema);
  const { session, key, deviceId } = await signIn(req, asked);
  const config = requireConfig();
  const answer: Session = {
    access_token: session.accessToken,
    expires_at: session.expiresAt,
    user_id: config.ownerUserId,
    device_id: deviceId,
    supabase_url: config.supabaseUrl,
    anon_key: config.supabaseAnonKey,
  };
  // A client that is not a browser keeps its own tokens, and is sent no cookie (spec 22).
  if (asked.device.kind === "client")
    return json({ ...answer, refresh_token: session.refreshToken } satisfies ClientSession);
  return setSessionCookies(req, json(answer), key, deviceId);
});
