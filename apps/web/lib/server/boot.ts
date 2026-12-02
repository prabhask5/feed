import { applyPasscodeReset, getConfig } from "./config";
import { startJobs } from "./jobs";
import { migrate } from "./setup";

declare global {
  var __feedBooted: boolean | undefined;
}

/** What the server does once when it starts. Never throws: a step that fails is logged and the server still starts. */
export async function boot(): Promise<void> {
  if (globalThis.__feedBooted) return;
  globalThis.__feedBooted = true;
  try {
    if (applyPasscodeReset()) {
      console.info(
        "[boot] RESET_PASSCODE is set: the passcode was cleared. Open the app to choose a new one, then remove RESET_PASSCODE.",
      );
    }
  } catch (err) {
    console.error(
      "[boot] could not apply RESET_PASSCODE:",
      err instanceof Error ? err.message : err,
    );
  }
  // Beside the server starting, not before it: a slow database must not hold up the health check.
  void migrateOnBoot();
  startJobs();
}

/** Waits between attempts while the database cannot be reached: it may still be starting. */
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 300_000];

/** Applies pending migrations after an update, with no step for the owner. */
async function migrateOnBoot(
  delays: readonly number[] = RETRY_DELAYS_MS,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<"applied" | "current" | "manual" | "failed" | "unconfigured"> {
  for (let attempt = 0; ; attempt++) {
    try {
      const config = getConfig();
      // Before setup has connected Supabase there is nothing to migrate.
      if (!config.supabaseUrl || !config.supabaseAnonKey || !config.supabaseServiceRoleKey)
        return "unconfigured";
      const result = await migrate();
      if (result.ok) {
        if (result.applied.length > 0) {
          console.info(
            `[boot] applied migrations ${result.applied.join(", ")} (${result.method}); schema version ${result.schemaVersion}`,
          );
        }
        return result.applied.length > 0 ? "applied" : "current";
      }
      if (result.method === "manual") {
        console.warn(
          "[boot] the database is behind and there is no automatic way in. Add the Postgres connection string, or run the SQL from the setup page.",
        );
        return "manual";
      }
      console.error(`[boot] migrations failed (${result.method}): ${result.message}`);
    } catch (err) {
      console.error("[boot] could not run migrations:", err instanceof Error ? err.message : err);
    }
    const delay = delays[attempt];
    if (delay === undefined) return "failed";
    await wait(delay);
  }
}
