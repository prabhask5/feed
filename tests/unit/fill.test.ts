// The command that fills a Feed with invented thoughts (`pnpm dev:seed --into`): whose journal it
// may write into. Everybody else's is not even asked to change anything.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { fill } from "../support/fill.ts";

let server: Server | undefined;
afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined))));

/** A Feed that answers what it is told to, and what was sent to it to change something. */
async function feed(answers: Record<string, object>) {
  const sent: string[] = [];
  const made = createServer((from, to) => {
    const path = (from.url ?? "").replace("/api/v1", "");
    if (from.method !== "GET") sent.push(path);
    to.setHeader("Content-Type", "application/json");
    to.end(JSON.stringify(answers[path] ?? {}));
  });
  server = made;
  await new Promise<void>((resolve) => made.listen(0, "127.0.0.1", resolve));
  return { sent, at: `http://127.0.0.1:${(made.address() as AddressInfo).port}` };
}
const NONE = { supabase_url: false, anon_key: false, service_role_key: false, database_url: false };

describe("a Feed is left as it is", () => {
  it("when its journal is on another Supabase", async () => {
    const { at, sent } = await feed({
      "/instance": { configured: true, supabase_url: "https://mine.example.com" },
    });
    await expect(fill(at, [])).rejects.toThrow("That Feed is on another Supabase.");
    expect(sent).toEqual([]);
  });

  it("when its environment says which Supabase it is on, which it does not tell", async () => {
    const { at, sent } = await feed({
      "/instance": { configured: false, supabase_url: null },
      "/setup/state": { from_env: { ...NONE, supabase_url: true } },
    });
    await expect(fill(at, [])).rejects.toThrow("Its environment says which Supabase it is on.");
    expect(sent).toEqual([]);
  });

  it("when it is not on this computer", async () => {
    await expect(fill("https://feed.example.com", [])).rejects.toThrow(
      "That Feed is not on this computer.",
    );
  });

  it("when it was set up and is on another Supabase all the same: no thought is sent", async () => {
    const { at, sent } = await feed({
      "/instance": { configured: false, supabase_url: "https://mine.example.com" },
      "/setup/state": { from_env: NONE },
      "/setup/connect": { ok: true },
    });
    await expect(fill(at, [])).rejects.toThrow("That Feed is on another Supabase.");
    expect(sent).not.toContain("/auth/passcode");
    expect(sent).not.toContain("/sync/push");
  });
});
