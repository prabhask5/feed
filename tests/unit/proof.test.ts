import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const RIGHT = "917305826417";
const WRONG = "804217359062";
const rows: unknown[] = [];
let known = true;

process.env.FEED_DATA_DIR = mkdtempSync(join(tmpdir(), "feed-proof-"));
let passcodeHash = "";
vi.mock("@web/lib/server/config.ts", async (original) => ({
  ...(await original<object>()),
  getConfig: () => ({ passcodeHash, ownerUserId: "owner", publicAppUrl: null }),
  requireConfig: () => ({ passcodeHash, ownerUserId: "owner" }),
}));
const tokens = {
  select: () => tokens,
  eq: () => tokens,
  is: () => tokens,
  maybeSingle: async () => ({
    data: known ? { id: "token", last_used_at: new Date().toISOString() } : null,
  }),
};
vi.mock("@web/lib/server/supabase.ts", () => ({
  // A database that takes nothing down, so that the server says that it could not write.
  adminClient: () => ({
    from: (table: string) =>
      table.endsWith("_api_tokens")
        ? tokens
        : {
            insert: (row: unknown) => {
              rows.push(row);
              throw new Error("the database is away");
            },
          },
  }),
  statelessClient: () => ({
    auth: {
      signInWithPassword: async () => ({
        data: { session: { access_token: "a", refresh_token: "r", expires_in: 3600 } },
      }),
    },
  }),
  tokenClient: () => ({}),
  decodeJwt: () => null,
}));

const { api, json } = await import("@web/lib/server/http.ts");
const { proven } = await import("@web/lib/server/auth.ts");
const { hashPasscode } = await import("@web/lib/server/passcode.ts");
const { resetRateLimits } = await import("@web/lib/server/rate-limit.ts");
const { clearLockout, readLockout } = await import("@web/lib/server/lockout.ts");
const { createTokenRequestSchema } = await import("@feed/shared/api");

/** Takes whatever is left of the body. */
const anything = {
  parse: (sent: unknown) => sent,
} as unknown as typeof createTokenRequestSchema;
const seen: unknown[] = [];
const route = api(async (req) => {
  const { body } = await proven(req);
  const rest = await body(anything);
  seen.push(rest);
  if ((rest as { fail?: boolean }).fail) throw new Error("something of the server's broke");
  return json(createTokenRequestSchema.strict().parse(rest));
});
const ask = async (body: string, address = "10.0.0.1") => {
  const res = await route(
    new Request("http://feed.test/api/v1/tokens", {
      method: "POST",
      headers: { authorization: "Bearer fd_x", "x-forwarded-for": address },
      body,
    }) as Parameters<typeof route>[0],
    { params: Promise.resolve({}) },
  );
  return { status: res.status, text: await res.text(), after: res.headers.get("retry-after") };
};
const sent = (passcode: unknown, rest = {}) =>
  ask(JSON.stringify({ name: "Watch", ...rest, proof: { passcode } }));

describe("the passcode beside an API token", () => {
  beforeAll(async () => {
    passcodeHash = await hashPasscode(RIGHT);
  });
  beforeEach(() => {
    known = true;
    seen.length = rows.length = 0;
    clearLockout();
    resetRateLimits();
  });

  it("is in no answer, no line the server prints, no row and no file", async () => {
    const said: string[] = [];
    const out = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((how) =>
        vi
          .spyOn(console, how)
          .mockImplementation(
            (...what) =>
              void said.push(what.map((w) => (w instanceof Error ? w.stack : String(w))).join()),
          ),
      ),
      vi.spyOn(process.stdout, "write").mockImplementation((text) => {
        said.push(String(text));
        return true;
      }),
      vi.spyOn(process.stderr, "write").mockImplementation((text) => {
        said.push(String(text));
        return true;
      }),
    ];
    const answers = [
      await sent(RIGHT),
      await sent(RIGHT, { name: 7 }),
      await sent(RIGHT, { unknown: true }),
      await sent(RIGHT, { fail: true }),
      await sent(WRONG),
      await sent(+RIGHT),
      await ask(`{"proof": {"passcode": "${RIGHT}"`),
      await ask(`{"proof": "${RIGHT}"}`),
      await ask(`"${RIGHT}"`),
      await ask(`["${RIGHT}"]`),
    ];
    for (const spy of out) spy.mockRestore();
    expect(answers.map((a) => a.status)).toEqual([
      200, 400, 400, 500, 403, 403, 400, 403, 403, 403,
    ]);
    // What the routes read has no proof in it any more.
    expect(seen).toEqual([
      { name: "Watch" },
      { name: 7 },
      { name: "Watch", unknown: true },
      { name: "Watch", fail: true },
    ]);
    // (The server did print, and did write: else this says nothing.)
    expect(said.join("\n")).toContain("could not record the event");
    expect(said.join("\n")).toContain("something of the server's broke");
    expect(rows).toHaveLength(1);
    const dir = process.env.FEED_DATA_DIR!;
    const files = readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8"));
    expect(files.length).toBeGreaterThan(0);
    const all = JSON.stringify([answers, said, rows, files]);
    for (const passcode of [RIGHT, WRONG]) expect(all.includes(passcode)).toBe(false);
  });

  it("is not looked at for a token that is not known", async () => {
    known = false;
    expect((await sent(RIGHT)).status).toBe(401);
    expect((await sent(WRONG)).status).toBe(401);
    expect(readLockout().failures).toBe(0);
  });

  it("is a wait, and no other word, when one address asks too often", async () => {
    const answers = [];
    for (let n = 0; n < 32; n++) answers.push(await sent(RIGHT));
    expect(answers.map((a) => a.status)).toEqual([...Array(30).fill(200), 429, 429]);
    expect(JSON.parse(answers[31]!.text).error).toMatchObject({ code: "wait", wrong: false });
    expect(Number(answers[31]!.after)).toBeGreaterThan(0);
  });
});
