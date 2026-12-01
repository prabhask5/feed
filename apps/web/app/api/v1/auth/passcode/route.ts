import { passcodeRequestSchema, type Session } from "@feed/shared/api";
import { setSessionCookies, signIn } from "@/lib/server/auth";
import { requireConfig } from "@/lib/server/config";
import { api, body, json } from "@/lib/server/http";

export const POST = api(async (req) => {
  const { session, deviceId } = await signIn(req, await body(req, passcodeRequestSchema));
  const config = requireConfig();
  const answer: Session = {
    access_token: session.accessToken,
    expires_at: session.expiresAt,
    user_id: config.ownerUserId,
    device_id: deviceId,
    supabase_url: config.supabaseUrl,
    anon_key: config.supabaseAnonKey,
  };
  return setSessionCookies(req, json(answer), session, deviceId);
});
