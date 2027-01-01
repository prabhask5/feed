// What something else says in Supabase's place (a gateway that is starting, a proxy that has lost its way)
// is not the database's word: nothing is saved, empty, stopped or signed out by it. And where one of several
// steps failed, the same request sent again does the rest. The server's own routes, against a small
// Supabase that keeps its rows and gives such an answer on request.
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.FEED_DATA_DIR = mkdtempSync(join(tmpdir(), "feed-false-"));
/** Quick: what is tried here is what the answers are taken for. The real one is tried in e2e/proof.spec.ts. */
vi.mock("@web/lib/server/passcode.ts", async (original) => {
  const { createHash } = await import("node:crypto");
  const quick = (text: string) => `quick ${createHash("sha256").update(text).digest("hex")}`;
  return {
    ...(await original<object>()),
    hashPasscode: async (text: string) => quick(text),
    verifyPasscode: async (hash: string, text: string) => hash === quick(text),
  };
});

const PASSCODE = "246810";
const [OWNER, TOKEN, LAPTOP, SESSION, THOUGHT, NOBODY] = [..."123456"].map(
  (n) => `${n.repeat(8)}-0000-4000-8000-000000000000`,
) as [string, string, string, string, string, string];

// ── a small Supabase ────────────────────────────────────────────────────────
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let sessions: Set<string>;
let password: string;
/** What is said in the place of an answer, by the method and the table or function that is asked for. */
let wrong: Record<string, Answer>;
type Answer = (typeof FALSE)[number];
const FALSE = ["broken", "empty", "lost", "none", "starting", "odd"] as const;
const SAID: Record<Answer, [number, string]> = {
  broken: [500, `{"message":"the database is away"}`],
  empty: [200, ""],
  lost: [404, ""],
  none: [404, "[]"],
  starting: [200, `{"status":"starting"}`],
  odd: [200, `[{"status":"starting"}]`],
};

const part = (what: object) => Buffer.from(JSON.stringify(what)).toString("base64url");
const jwt = (session_id: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${part({})}.${part({ sub: OWNER, exp, session_id })}.x`;
};
const sessionOf = (req: http.IncomingMessage) =>
  JSON.parse(Buffer.from(req.headers.authorization!.split(".")[1]!, "base64url").toString())
    .session_id as string;

/** Of a table's rows, those that are asked for. */
const matches = (row: Row, params: URLSearchParams) =>
  [...params].every(([column, filter]) => {
    const value = row[column] ?? null;
    if (filter === "is.null") return value === null;
    if (filter.startsWith("eq.")) return String(value) === filter.slice(3);
    if (filter.startsWith("in.(")) return filter.slice(4, -1).split(",").includes(String(value));
    return true;
  });

const server = http.createServer(async (req, res) => {
  let text = "";
  for await (const piece of req) text += piece;
  const url = new URL(req.url!, "http://supabase.test");
  const method = req.method!;
  const name = url.pathname.replace(/^\/(rest|auth)\/v1\//, "").replace(/\/[0-9a-f-]{36}$/, "");
  const say = (status: number, what?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(what === undefined ? "" : typeof what === "string" ? what : JSON.stringify(what));
  };
  const how = wrong[`${method} ${name}`];
  if (how) return say(...SAID[how]);
  const over = () => say(403, { code: "session_not_found", message: "Session not found" });

  if (name === "token" && url.searchParams.get("grant_type") === "refresh_token") {
    const id = (JSON.parse(text) as { refresh_token: string }).refresh_token;
    if (!sessions.has(id))
      return say(400, { code: "refresh_token_not_found", message: "Invalid Refresh Token" });
    const user = { id: OWNER };
    return say(200, { access_token: jwt(id), refresh_token: id, expires_in: 3600, user });
  }
  if (name === "token") {
    const grant = JSON.parse(text) as { password?: string };
    if (grant.password !== password) return say(400, { code: "invalid_credentials" });
    const id = randomUUID();
    sessions.add(id);
    const user = { id: OWNER };
    return say(200, { access_token: jwt(id), refresh_token: id, expires_in: 3600, user });
  }
  if (name === "user") return sessions.has(sessionOf(req)) ? say(200, { id: OWNER }) : over();
  if (name === "logout") {
    if (!sessions.delete(sessionOf(req))) return over();
    if (url.searchParams.get("scope") === "global") sessions.clear();
    return say(204);
  }
  if (name === "admin/users") {
    if (!url.pathname.endsWith(OWNER))
      return say(404, { code: "user_not_found", message: "User not found" });
    // As the auth server does it: with a new password every session is over.
    password = (JSON.parse(text) as { password: string }).password;
    sessions.clear();
    return say(200, { id: OWNER });
  }
  if (url.pathname === "/pg/query") {
    const { query } = JSON.parse(text) as { query: string };
    const id = /auth\.sessions where id = '([^']+)'/.exec(query)?.[1];
    return say(200, id ? [{ gone: Number(sessions.delete(id)) }] : [{ ok: 1 }]);
  }
  if (name === "rpc/fd_apply_ops") {
    const { ops } = JSON.parse(text) as { ops: unknown[] };
    return say(
      200,
      ops.map(() => ({ status: "applied" })),
    );
  }
  if (name === "rpc/fd_pull") return say(200, { seq: 1, more: false });
  if (name.startsWith("rpc/")) return say(204);

  const table = (tables[name] ??= []);
  const mine = table.filter((row) => matches(row, url.searchParams));
  if (method === "POST") {
    const row = { id: randomUUID(), created_at: new Date().toISOString(), ...JSON.parse(text) };
    table.push(row);
    mine.splice(0, mine.length, row);
  }
  if (method === "PATCH") for (const row of mine) Object.assign(row, JSON.parse(text));
  if (method === "DELETE") tables[name] = table.filter((row) => !mine.includes(row));
  if (method !== "GET" && !req.headers.prefer?.includes("return=representation"))
    return say(method === "POST" ? 201 : 204);
  const range = { "content-range": mine.length ? `0-${mine.length - 1}/*` : "*/*" };
  const isOne = req.headers.accept?.includes("vnd.pgrst.object");
  if (isOne && mine.length !== 1) return say(406, { code: "PGRST116", message: "Not one row" });
  return say(method === "POST" ? 201 : 200, isOne ? mine[0] : mine, range);
});
await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

// ── the server ──────────────────────────────────────────────────────────────
const { updateStoredConfig, readStoredConfig } = await import("@web/lib/server/config.ts");
const { hashPasscode } = await import("@web/lib/server/passcode.ts");
const { resetRateLimits } = await import("@web/lib/server/rate-limit.ts");
const { createPasscode } = await import("@web/lib/server/setup.ts");
const { adminClient, tokenClient } = await import("@web/lib/server/supabase.ts");
const tokens = await import("@web/app/api/v1/tokens/route.ts");
const oneToken = await import("@web/app/api/v1/tokens/[id]/route.ts");
const devices = await import("@web/app/api/v1/devices/route.ts");
const device = await import("@web/app/api/v1/devices/[id]/route.ts");
const leave = await import("@web/app/api/v1/auth/signout/route.ts");
const leaveAll = await import("@web/app/api/v1/auth/signout-everywhere/route.ts");
const exported = await import("@web/app/api/v1/export/route.ts");
const thoughts = await import("@web/app/api/v1/thoughts/route.ts");
const thought = await import("@web/app/api/v1/thoughts/[id]/route.ts");
const push = await import("@web/app/api/v1/sync/push/route.ts");
const pull = await import("@web/app/api/v1/sync/pull/route.ts");
const place = await import("@web/app/api/v1/places/[id]/route.ts");

const config = {
  supabaseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  supabaseAnonKey: "anon",
  supabaseServiceRoleKey: "service",
  schemaVerified: true,
  ownerUserId: OWNER,
  ownerPassword: "the owner's",
  passcodeHash: await hashPasscode(PASSCODE),
  passcodeShape: { kind: "digits" as const, length: 6 },
  setupCompletedAt: new Date().toISOString(),
};
const hashOf = async (token: string) =>
  (await import("node:crypto")).createHash("sha256").update(token).digest("hex");
const tokenHash = await hashOf("fd_good");

let from = 0;
/** `as`: an API token with the passcode beside it, or the session of a laptop: sent along, or behind its browser's cookie. */
async function ask(
  route: unknown,
  { as = "token", method = "POST", id = TOKEN, body = {} as object, query = "" } = {},
) {
  const isRead = method === "GET";
  const sent = as === "token" ? { ...body, proof: { passcode: PASSCODE } } : body;
  const req = Object.assign(
    new Request("http://app.test/api/v1/x", {
      method,
      headers: {
        ...(as === "cookie"
          ? {}
          : { authorization: `Bearer ${as === "token" ? "fd_good" : jwt(SESSION)}` }),
        "x-forwarded-for": `10.1.${Math.floor(++from / 250)}.${from % 250}`,
      },
      ...(isRead ? {} : { body: JSON.stringify(sent) }),
    }),
    {
      nextUrl: new URL(`http://app.test/api/v1/x${query}`),
      cookies: {
        has: () => as === "cookie",
        get: () => (as === "cookie" ? { value: SESSION } : undefined),
      },
    },
  );
  const res = await (route as (...all: unknown[]) => Promise<Response>)(req, {
    params: Promise.resolve({ id }),
  });
  const said = await res.text();
  const json = said.startsWith("{") ? JSON.parse(said) : null;
  return { status: res.status, code: json?.error?.code as string | undefined, json };
}
const AWAY = { status: 502, code: "upstream_error" };

const rowOf = (table: string, id: string) => tables[table]!.find((row) => row.id === id);
const isListed = (id: string) => {
  const row = rowOf("fd_devices", id);
  return row !== undefined && !row.revoked_at;
};
function begin() {
  const now = new Date().toISOString();
  const token = { id: TOKEN, user_id: OWNER, token_hash: tokenHash, revoked_at: null };
  const times = { last_seen_at: now, created_at: now, revoked_at: null };
  const laptop = { id: LAPTOP, user_id: OWNER, name: "Laptop", kind: "web", ...times };
  const thought = {
    ...{ id: THOUGHT, body: "The plants need water.", revision: 1, pinned: false },
    ...{ written_at: now, created_at: now, updated_at: now, deleted_at: null },
  };
  tables = {
    fd_api_tokens: [
      { ...token, name: "iPhone", hint: "fd_good", last_used_at: now, created_at: now },
    ],
    fd_devices: [{ ...laptop, auth_session_id: SESSION }],
    fd_thoughts: [thought],
  };
  sessions = new Set([SESSION]);
  password = config.ownerPassword;
  wrong = {};
  updateStoredConfig(config);
  resetRateLimits();
}

/**
 * Whichever step fails, and however: nobody is told that it is done. Then the same once more, with
 * everything well.
 */
async function finishes(
  steps: string[],
  act: () => Promise<{ status: number; code?: string }>,
  isDone: () => boolean,
  again = act,
) {
  for (const step of steps)
    for (const how of FALSE) {
      // (supabase-js asks for half a minute whether that is over.)
      if (step === "POST token" && how === "broken") continue;
      begin();
      expect(isDone()).toBe(false);
      wrong = { [step]: how };
      const { status, code } = await act();
      expect({ status, code }, `${step} ${how}`).toEqual(AWAY);
      wrong = {};
      expect((await again()).status, `${step} ${how}, again`).toBe(200);
      expect(isDone(), `${step} ${how}, again`).toBe(true);
    }
}

// (Each step fails in six ways, and is done again.)
describe("an answer that is not Supabase's", { timeout: 30_000 }, () => {
  beforeEach(() => {
    begin();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("saves and reads nothing", async () => {
    const op = { kind: "thought.pin", op_id: THOUGHT, id: THOUGHT, pinned: true };
    const read = { as: "session", method: "GET" };
    for (const how of FALSE) {
      wrong = { "POST rpc/fd_apply_ops": how, "POST rpc/fd_pull": how };
      const rename = { as: "session", method: "PATCH", id: THOUGHT, body: { name: "The garden" } };
      for (const [what, route, asked] of [
        ["edit", thought.PATCH, { ...rename, body: { body: "Watered." } }],
        ["push", push.POST, { as: "session", body: { ops: [op] } }],
        ["pull", pull.GET, { ...read, query: "?since=0" }],
        ["rename", place.PATCH, rename],
      ] as const)
        expect(await ask(route, asked), `${what} ${how}`).toMatchObject(AWAY);
      // The new name is kept, and then the place cannot be read: that is not "there is no such place".
      wrong = { "GET fd_places": how };
      if (how !== "odd") expect(await ask(place.PATCH, rename), how).toMatchObject(AWAY);
      wrong = { "GET fd_thoughts": how };
      expect(await ask(thought.GET, { ...read, id: THOUGHT }), how).toMatchObject(AWAY);
      expect(await ask(thoughts.GET, read), how).toMatchObject(AWAY);
      // (A row that has nothing of a thought has no date, and that is an error of another name.)
      const file = await ask(exported.GET, read);
      if (how === "odd") expect(file.status).toBe(500);
      else expect(file, how).toMatchObject(AWAY);
      wrong = { "GET fd_devices": how };
      expect(await ask(devices.GET, read), how).toMatchObject(AWAY);
      wrong = { "POST fd_api_tokens": how };
      const made = { as: "session", body: { name: "Watch" } };
      expect(await ask(tokens.POST, made), how).toMatchObject(AWAY);
      // Nor does it say that a session is over.
      wrong = { "GET user": how };
      expect(await ask(devices.GET, read), how).toMatchObject(AWAY);
    }
  });

  it("is a failure also where no rows are asked for", async () => {
    for (const how of FALSE) {
      if (how === "starting" || how === "odd") continue;
      wrong = { "DELETE fd_devices": how, "POST rpc/fd_any": how };
      for (const db of [adminClient(config), tokenClient(jwt(SESSION), config)]) {
        expect((await db.from("fd_devices").delete().eq("id", LAPTOP)).error, how).not.toBeNull();
        expect((await db.rpc("fd_any")).error, how).not.toBeNull();
      }
    }
    wrong = {};
    const db = adminClient(config);
    expect((await db.from("fd_devices").delete().eq("id", LAPTOP)).error).toBeNull();
    expect((await db.rpc("fd_any")).error).toBeNull();
  });

  it("is told from the database's own word that there is nothing", async () => {
    tables.fd_thoughts = [];
    const db = tokenClient(jwt(SESSION), config);
    const none = await db.from("fd_thoughts").select("id");
    expect(none).toMatchObject({ data: [], error: null, status: 200 });
    const list = await ask(thoughts.GET, { as: "session", method: "GET" });
    expect(list).toMatchObject({ status: 200, json: { thoughts: [] } });
    const one = { as: "session", method: "GET", id: THOUGHT };
    expect((await ask(thought.GET, one)).status).toBe(404);
    // Setup makes a new owner only where the auth server says in its words that the old one is gone.
    const { error } = await adminClient(config).auth.admin.updateUserById(NOBODY, {});
    expect(error).toMatchObject({ status: 404, message: "User not found" });
  });

  it("stops no token, and the next try does", async () => {
    const isDone = () => Boolean(rowOf("fd_api_tokens", TOKEN)!.revoked_at);
    const stop = () => ask(oneToken.DELETE, { as: "session", method: "DELETE" });
    await finishes(["PATCH fd_api_tokens"], stop, isDone);
    // The app that signs itself out.
    await finishes(["GET fd_api_tokens", "PATCH fd_api_tokens"], () => ask(leave.POST), isDone);
  });

  it("signs no device out, and the next try does", async () => {
    const isDone = () => !sessions.has(SESSION) && !isListed(LAPTOP);
    const steps = ["PATCH fd_devices", "POST logout"];
    const sent = () => ask(leave.POST, { as: "session" });
    await finishes(["GET user", ...steps], sent, isDone);
    await finishes(["POST token", ...steps], () => ask(leave.POST, { as: "cookie" }), isDone);
    const takeOff = () => ask(device.DELETE, { method: "DELETE", id: LAPTOP });
    await finishes(["GET fd_devices", "PATCH fd_devices"], takeOff, isDone);
    // The session is ended by SQL, and nothing said is not "it is over".
    for (const how of ["empty", "odd"] as const) {
      begin();
      wrong = { "POST /pg/query": how };
      expect(await takeOff(), how).toMatchObject(AWAY);
      expect(isListed(LAPTOP), how).toBe(true);
    }
  });

  it("signs nobody out everywhere, and the next try does", async () => {
    const isDone = () => !sessions.has(SESSION) && !isListed(LAPTOP);
    const steps = ["PATCH fd_devices", "PUT admin/users"];
    const sent = () => ask(leaveAll.POST, { as: "session" });
    await finishes(["GET user", ...steps], sent, isDone);
    await finishes([...steps, "POST logout"], () => ask(leaveAll.POST), isDone);
    // A token goes on, and the server still has the password there is.
    expect(rowOf("fd_api_tokens", TOKEN)!.revoked_at).toBeNull();
    expect(readStoredConfig()!.ownerPassword).toBe(password);
  });

  it("makes no owner who could not sign in", async () => {
    for (const how of FALSE)
      for (const [step, ownerUserId] of [
        ["PUT admin/users", OWNER],
        ["POST admin/users", null],
      ] as const) {
        begin();
        updateStoredConfig({ setupCompletedAt: null, passcodeHash: null, ownerUserId });
        wrong = { [step]: how };
        const made = createPasscode(PASSCODE, PASSCODE);
        await expect(made, `${step} ${how}`).rejects.toMatchObject({ code: "upstream_error" });
        expect(readStoredConfig()!.passcodeHash).toBeNull();
      }
  });

  it("sets no new passcode, and the next try does", async () => {
    const choose = async () => {
      // As the server finds it when it starts with RESET_PASSCODE.
      updateStoredConfig({ passcodeHash: null });
      return createPasscode(PASSCODE, PASSCODE).then(
        () => ({ status: 200 }),
        ({ code }: { code: string }) => ({ status: AWAY.status, code }),
      );
    };
    const isDone = () =>
      readStoredConfig()!.passcodeHash !== null && !isListed(LAPTOP) && sessions.size === 0;
    const steps = ["PATCH fd_devices", "PUT admin/users", "POST token", "POST logout"];
    await finishes(steps, choose, isDone);
  });
});
