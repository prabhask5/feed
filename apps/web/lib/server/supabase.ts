import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { asked } from "./asked";
import { requireConfig } from "./config";

export type Db = SupabaseClient;

const OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: asked },
};

let admin: { key: string; client: Db } | null = null;

/** The service role. Server only; row level security does not apply to it. */
export function adminClient(
  config: { supabaseUrl: string; supabaseServiceRoleKey: string } = requireConfig(),
): Db {
  const key = `${config.supabaseUrl}|${config.supabaseServiceRoleKey}`;
  if (admin?.key === key) return admin.client;
  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, OPTIONS);
  admin = { key, client };
  return client;
}

/** A client with no session, for signing in and refreshing. */
export function statelessClient(
  config: { supabaseUrl: string; supabaseAnonKey: string } = requireConfig(),
): Db {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, OPTIONS);
}

/** A client acting as the owner of an access token; row level security applies. */
export function tokenClient(
  token: string,
  config: { supabaseUrl: string; supabaseAnonKey: string } = requireConfig(),
): Db {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    ...OPTIONS,
    global: { fetch: asked, headers: { Authorization: `Bearer ${token}` } },
  });
}

export function decodeJwt(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}
