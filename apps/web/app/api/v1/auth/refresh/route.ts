import { type ClientSession, refreshRequestSchema } from "@feed/shared/api";
import { refreshFor } from "@/lib/server/auth";
import { requireConfig } from "@/lib/server/config";
import { api, body, json, limit } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** For a client that keeps its own tokens. A browser's are renewed by `GET /auth/session`. */
export const POST = api(async (req) => {
  limit(req, "refresh", 60);
  const { refresh_token } = await body(req, refreshRequestSchema);
  const session = await refreshFor(refresh_token);
  const config = requireConfig();
  return json({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
    expires_at: session.expiresAt,
    user_id: config.ownerUserId,
    device_id: null,
    supabase_url: config.supabaseUrl,
    anon_key: config.supabaseAnonKey,
  } satisfies ClientSession);
});
