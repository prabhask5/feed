import { getConfig } from "./config";
import { adminClient } from "./supabase";

/** How often the server's jobs run. Each does nothing when there is nothing to do. */
const EVERY_MS = 3_600_000;

/**
 * The purge (spec 08): thoughts that have been in the trash for thirty days are deleted for
 * good, and what they leave behind tells every device. The rule is in Postgres (`fd_purge`);
 * this only calls it. Running it twice changes nothing the second time.
 */
async function purge(): Promise<{ thoughts: number; ops: number } | null> {
  const config = getConfig();
  if (!config.configured || !config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  const { data, error } = await adminClient({
    supabaseUrl: config.supabaseUrl,
    supabaseServiceRoleKey: config.supabaseServiceRoleKey,
  }).rpc("fd_purge");
  if (error) throw new Error(error.message);
  return data as { thoughts: number; ops: number };
}

/** Starts the loop: a minute after the server, then every hour. Never throws. */
export function startJobs(): void {
  const run = () =>
    void purge().then(
      (done) => {
        if (done && done.thoughts > 0)
          console.info(`[jobs] the trash was emptied of ${done.thoughts} thought(s)`);
      },
      (err: unknown) =>
        console.warn("[jobs] the purge did not run:", err instanceof Error ? err.message : err),
    );
  setTimeout(run, 60_000).unref();
  setInterval(run, EVERY_MS).unref();
}
