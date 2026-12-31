// A journal instance for tests: where its configuration lives, how to empty it, and how to
// set it up against the local Supabase stack (`pnpm stack:up`) the way the wizard would.
import { readFileSync, rmSync } from "node:fs";
import type { APIRequestContext, Page } from "@playwright/test";
import type { Session } from "@feed/shared/api";
import { fromRoot } from "./paths.ts";

/** The `/data` of the journal instance the e2e suite runs against. */
export const DATA_DIR = fromRoot("tests/.tmp/journal");
/** An invented passcode. */
export const PASSCODE = "314159";

/** The local stack's address and keys (dev/supabase/dev.env). */
export function stack(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  databaseUrl: string;
} {
  const env = Object.fromEntries(
    [...readFileSync(fromRoot("dev/supabase/dev.env"), "utf8").matchAll(/^([A-Z_]+)=(.*)$/gm)].map(
      (m) => [m[1], m[2]],
    ),
  ) as Record<string, string>;
  return {
    url: env.SUPABASE_URL as string,
    anonKey: env.SUPABASE_ANON_KEY as string,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY as string,
    databaseUrl: env.DATABASE_URL as string,
  };
}

/** Back to an instance nobody has set up. The server notices: it reads its files when asked. */
export function resetInstance(dir = DATA_DIR): void {
  rmSync(`${dir}/config.json`, { force: true });
  rmSync(`${dir}/lockout.json`, { force: true });
}

/** A passcode from before they were digits only: nothing chooses one any longer. */
export async function writePhrase(phrase: string, dir = DATA_DIR): Promise<void> {
  process.env.FEED_DATA_DIR = dir;
  const { getConfig, updateStoredConfig } = await import("../../apps/web/lib/server/config.ts");
  const { hashPasscode, shapeOf } = await import("../../apps/web/lib/server/passcode.ts");
  updateStoredConfig({
    passcodeHash: await hashPasscode(phrase),
    passcodeShape: shapeOf(phrase),
    passcodeVersion: getConfig().passcodeVersion + 1,
  });
}

/** Forgets the wrong passcodes, as waiting would. */
export function clearLockout(dir = DATA_DIR): void {
  rmSync(`${dir}/lockout.json`, { force: true });
}

/** A POST to the API that waits when told it has asked too often: a long run makes more calls in a minute than one address may. */
export async function post(
  request: APIRequestContext,
  path: string,
  data: unknown,
  token?: string,
) {
  for (;;) {
    const response = await request.post(`/api/v1${path}`, {
      data,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (response.status() !== 429) return response;
    await new Promise((resolve) =>
      setTimeout(resolve, (Number(response.headers()["retry-after"]) || 1) * 1000),
    );
  }
}

/** Sets the instance up through the setup API, unless it already is. */
export async function ensureSetup(
  request: APIRequestContext,
  passcode = PASSCODE,
  /** Another address for the local stack: a stand-in's, that can fail. */
  supabase = stack().url,
): Promise<void> {
  const state = async () =>
    (await (await request.get("/api/v1/setup/state")).json()) as {
      stage: string;
      passcode: { kind: string; length: number | null } | null;
    };
  const now = await state();
  // Set up by an earlier test or run, with a passcode of the kind the tests know.
  if (
    now.stage === "complete" &&
    now.passcode?.kind === "digits" &&
    now.passcode.length === passcode.length
  ) {
    // And its owner is still in the database: the local stack may have been made anew since.
    const known = await post(request, "/auth/passcode", {
      passcode,
      device: { name: "The test runner", kind: "web" },
    });
    if (known.ok()) {
      await post(request, "/auth/signout", {});
      return;
    }
  }
  // Another passcode, another database, or a setup that a test left half way: from the start.
  resetInstance();
  const { anonKey, serviceRoleKey, databaseUrl } = stack();
  const connected = await post(request, "/setup/connect", {
    supabase_url: supabase,
    anon_key: anonKey,
    service_role_key: serviceRoleKey,
    database_url: databaseUrl,
  });
  if (!(await connected.json()).ok)
    throw new Error(
      `Could not connect the local stack. Is it up? (pnpm stack:up)\n${await connected.text()}`,
    );
  const migrated = await post(request, "/setup/migrate", {});
  if (!(await migrated.json()).ok)
    throw new Error(`Could not prepare the database: ${await migrated.text()}`);
  const chosen = await post(request, "/setup/passcode", { passcode, confirm: passcode });
  if (!chosen.ok()) throw new Error(`Could not choose the passcode: ${await chosen.text()}`);
}

/** Signs a page's browser in, as the sign-in screen would, and gives its session. */
export async function signIn(
  page: Page,
  name = "A test browser",
  passcode = PASSCODE,
): Promise<Session> {
  clearLockout();
  const response = await post(page.request, "/auth/passcode", {
    passcode,
    device: { name, kind: "web" },
  });
  if (!response.ok()) throw new Error(`Could not sign in: ${await response.text()}`);
  return (await response.json()) as Session;
}
