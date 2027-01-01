import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireConfig } from "./config";

export type Db = SupabaseClient;

const OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

let admin: { key: string; client: Db } | null = null;

/**
 * A 404 with a list in it is no answer of PostgREST's, which says what is missing. supabase-js makes it "no
 * rows, and all is well": to the server that would be a token that was stopped, so it is a failure here.
 */
async function asked(...what: Parameters<typeof fetch>): Promise<Response> {
  const answer = await fetch(...what);
  if (answer.status !== 404) return answer;
  const text = await answer.text();
  return text.trimStart().startsWith("[")
    ? Response.json({ message: "Supabase did not answer." }, { status: 502 })
    : new Response(text, { status: 404, statusText: answer.statusText, headers: answer.headers });
}

/** The service role. Server only; row level security does not apply to it. */
export function adminClient(
  config: { supabaseUrl: string; supabaseServiceRoleKey: string } = requireConfig(),
): Db {
  const key = `${config.supabaseUrl}|${config.supabaseServiceRoleKey}`;
  if (admin?.key === key) return admin.client;
  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    ...OPTIONS,
    global: { fetch: asked },
  });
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
    global: { headers: { Authorization: `Bearer ${token}` } },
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
