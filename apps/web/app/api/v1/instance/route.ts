import type { Instance } from "@feed/shared/api";
import { getConfig } from "@/lib/server/config";
import { api, json } from "@/lib/server/http";
import { modelAt } from "@/lib/server/meaning/embed";
import { vapidKeys } from "@/lib/server/push";
import { setupState } from "@/lib/server/setup";
import { VERSION } from "@/lib/server/version";

export const dynamic = "force-dynamic";

/**
 * What this server is (spec 22): the first thing a client asks, given only the address.
 * Open to anyone. It names nothing secret: the Supabase address and its anon key are what
 * every signed-in page is sent, and guard nothing by themselves.
 */
export const GET = api(() => {
  const state = setupState();
  const done = state.stage === "complete";
  let config: ReturnType<typeof getConfig> | undefined;
  try {
    config = getConfig();
  } catch {
    // A configuration that cannot be read: said by `unreadable` in /setup/state.
  }
  const answer: Instance = {
    name: "Feed",
    version: VERSION,
    api_version: 1,
    configured: done,
    stage: state.stage,
    passcode: done ? state.passcode : null,
    supabase_url: done ? (config?.supabaseUrl ?? null) : null,
    anon_key: done ? (config?.supabaseAnonKey ?? null) : null,
    features: { meaning: modelAt() !== null, push: true },
    vapid_public_key: done ? vapidKeys().publicKey : null,
    limits: {
      thought_characters: 20_000,
      ops_per_push: 100,
      rows_per_pull: 2000,
      import_bytes: 20_000_000,
    },
  };
  return json(answer);
});
