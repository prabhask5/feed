// What Settings → Connection says of the server's side (spec 24): where the owner's Supabase is,
// whether it answers, how its tables are and how they are kept up to date. Never a key.
import { LATEST_SCHEMA_VERSION } from "@feed/db";
import type { Connection } from "@feed/shared/api";
import { requireConfig, resetPasscodeRequested } from "./config";
import { appSecret } from "./secret";
import { type Check, pgMetaQuery, probeSupabase, readSchemaVersion } from "./setup";

export async function connection(): Promise<Connection> {
  const config = requireConfig();
  const from = performance.now();
  let version: number | null = null;
  let reachable = true;
  try {
    version = await readSchemaVersion();
  } catch {
    reachable = false;
  }
  const answered_ms = reachable ? Math.round(performance.now() - from) : null;
  const viaMeta =
    !config.databaseUrl &&
    reachable &&
    (await pgMetaQuery("select 1 as ok").then(
      () => true,
      () => false,
    ));
  return {
    supabase_url: config.supabaseUrl,
    reachable,
    answered_ms,
    schema_version: version,
    latest_version: LATEST_SCHEMA_VERSION,
    updates: config.databaseUrl ? "connection" : viaMeta ? "pg-meta" : "manual",
    secret_from: appSecret().source,
    reset_passcode_set: resetPasscodeRequested(),
  };
}

/** Looks at everything setup looked at, with what was saved then. Changes nothing. */
export async function testConnection(): Promise<{ ok: boolean; checks: Check[] }> {
  const config = requireConfig();
  const checks = await probeSupabase({
    url: config.supabaseUrl,
    anonKey: config.supabaseAnonKey,
    serviceRoleKey: config.supabaseServiceRoleKey,
  });
  return { ok: checks.every((check) => check.ok), checks };
}
