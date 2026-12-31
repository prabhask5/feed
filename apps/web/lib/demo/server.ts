// The demo's server, as the page asks it (spec 18): signing in, devices, tokens and setting up,
// answered in this page with invented things and the words of the real one. Thoughts go another way:
// a worker keeps them, with the rules of the real database (workers/demo.worker.ts).
import type { ApiToken, Device, Passkey, SetupState } from "@feed/shared/api";
import type { PasscodeShape } from "@feed/shared/api";
import { uuidv7 } from "@feed/local";
import { VERSION } from "@/lib/version";

/** The passcode of the demo, until another is chosen. */
const FIRST_CODE = "123456";
const CODE = "fd-demo-code";
export const passcode = {
  get now(): string {
    return sessionStorage.getItem(CODE) ?? FIRST_CODE;
  },
  set now(code: string) {
    sessionStorage.setItem(CODE, code);
  },
};
const shapeOf = (code: string): PasscodeShape => ({ kind: "digits", length: code.length });

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const device = (name: string, days: number, current = false): Device => ({
  id: uuidv7(),
  name,
  kind: "web",
  last_seen_at: ago(days),
  created_at: ago(days + 90),
  current,
});
const token = (name: string, hint: string, used: number | null): ApiToken => ({
  id: uuidv7(),
  name,
  hint,
  last_used_at: used === null ? null : ago(used),
  created_at: ago(60),
});

/** How the server is just now. What a journey changes about it is here. */
export const server = {
  /** How long an answer takes, in milliseconds. */
  slow: 140,
  /** It cannot be reached. */
  away: false,
  stage: "complete" as SetupState["stage"],
  /** Its tables are as many versions behind. */
  behind: 0,
  /** It has a way in to bring them up to date by itself. */
  byItself: true,
  /** `RESET_PASSCODE` was left in its environment. */
  reset: false,
  /** What its own check of the connection finds wrong. */
  wrong: undefined as "service" | "live" | undefined,
  /**
   * What goes wrong, each of them once: a key is refused, the tables have to be made by hand, and
   * there are no live updates (which stays so), a passkey is not kept.
   */
  troubles: [] as ("starting" | "key" | "tables" | "quiet" | "passkey")[],
  /** The Feed it has, when it has another one than the page. */
  version: undefined as string | undefined,
  /** `APP_SECRET` is another one now, and the keys are in its environment. */
  isLost: false,
  fails: 0,
  until: 0,
  devices: [
    device("This device", 0, true),
    device("Kitchen iPad", 1),
    device("Old laptop", 23),
  ] as Device[],
  passkeys: [] as Passkey[],
  tokens: [token("My Shortcut", "fd_8Kq", 0), token("Kitchen button", "fd_x2A", null)],
};

const said = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers });
const refused = (status: number, code: string, message: string, retry_after_seconds?: number) =>
  said({ error: { code, message, retry_after_seconds } }, status);

const state = (): SetupState => ({
  stage: server.stage,
  unreadable: server.isLost,
  from_env: {
    supabase_url: server.isLost,
    anon_key: server.isLost,
    service_role_key: server.isLost,
    database_url: false,
  },
  passcode: server.stage === "complete" ? shapeOf(passcode.now) : null,
  passcode_version: 1,
  passkeys: server.passkeys.map(({ id }) => id),
});
const session = () => ({
  access_token: "demo",
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user_id: "00000000-0000-7000-8000-000000000001",
  device_id: server.devices[0]?.id ?? null,
  supabase_url: "https://supabase.example",
  anon_key: "demo",
});

const wrongCode = () => {
  const wait = ++server.fails < 5 ? 0 : 30 * 2 ** (server.fails - 5);
  if (wait > 0) server.until = Date.now() + wait * 1000;
  return wait > 0
    ? locked()
    : refused(401, "unauthorized", "That passcode didn't work. Try again.");
};
const locked = () => {
  const seconds = Math.ceil((server.until - Date.now()) / 1000);
  return refused(429, "locked", `Too many attempts. Try again in ${seconds} seconds.`, seconds);
};

type Said = Record<string, string>;
/** The newest version of Feed's tables, as the demo has it. */
const LATEST = 14;
const KEY_REFUSED = "The secret key was refused. Copy it again from your Supabase settings.";
const NOT_LIVE =
  "Your Supabase does not tell of changes as they happen. Feed asks every thirty seconds instead.";
const SQL = `-- Feed: the tables, and what guards them. An invented script: the real one is longer.
create table if not exists public.fd_thoughts (
  id uuid primary key,
  body text not null,
  written_at timestamptz not null
);
alter table public.fd_thoughts enable row level security;
`.repeat(9);
const check = (id: string, ok: boolean, message = "") => ({ id, label: id, ok, message });

/** Whether that goes wrong now. It does so once. */
const isTrouble = (what: "starting" | "key" | "tables" | "passkey"): boolean => {
  const at = server.troubles.indexOf(what);
  if (at >= 0) server.troubles.splice(at, 1);
  return at >= 0;
};

const ROUTES: Record<string, (typed: Said, id: string) => Response> = {
  "GET /instance": () => said({ name: "Feed", version: server.version ?? VERSION }),
  "GET /auth/session": () => said(session()),
  "POST /auth/passcode": ({ passcode: typed }) => {
    if (server.until > Date.now()) return locked();
    if (typed !== passcode.now) return wrongCode();
    server.fails = 0;
    return said(session());
  },
  "POST /auth/passcode/change": ({ current, passcode: chosen }) => {
    if (current !== passcode.now) return refused(401, "unauthorized", "That is not it.");
    passcode.now = chosen as string;
    return said({ ok: true });
  },
  "POST /auth/passkey/options": () => said({ challenge: "ZGVtbw", rpId: location.hostname }),
  "POST /auth/passkey": () => said(session()),
  "GET /auth/passkeys": () => said({ passkeys: server.passkeys }),
  "POST /auth/passkeys/options": () => said({ challenge: "ZGVtbw", user: { id: "ZGVtbw" } }),
  "POST /auth/passkeys": ({ name }) => {
    if (isTrouble("passkey")) return refused(500, "internal_error", "It was not kept.");
    const made = {
      id: uuidv7(),
      name: name as string,
      host: location.hostname,
      created_at: ago(0),
      last_used_at: null,
    };
    server.passkeys = [made, ...server.passkeys];
    return said(made, 201);
  },
  "DELETE /auth/passkeys": (_, id) => {
    server.passkeys = server.passkeys.filter((each) => each.id !== id);
    return said({ ok: true });
  },
  "POST /auth/signout": () => said({ ok: true }),
  "POST /auth/signout-everywhere": () => said({ ok: true }),
  "GET /devices": () => said({ devices: server.devices }),
  "DELETE /devices": (_, id) => {
    server.devices = server.devices.filter((each) => each.id !== id);
    return said({ ok: true });
  },
  "GET /tokens": () => said({ tokens: server.tokens }),
  "POST /tokens": ({ name }) => {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    const secret = `fd_${Array.from(crypto.getRandomValues(new Uint8Array(43)), (n) => letters[n % letters.length]).join("")}`;
    const made = { ...token(name as string, secret.slice(0, 6), null), created_at: ago(0) };
    server.tokens = [made, ...server.tokens];
    return said({ ...made, token: secret }, 201);
  },
  "DELETE /tokens": (_, id) => {
    server.tokens = server.tokens.filter((each) => each.id !== id);
    return said({ ok: true });
  },
  "GET /setup/state": () => said(state()),
  "POST /setup/check": (typed) => {
    const value = typed[typed.field as string] ?? "";
    if (typed.field === "supabase_url" && !/^https?:\/\/./.test(value))
      return said({
        ok: false,
        message: "That is not an address. It looks like https://database.example.com.",
      });
    if (typed.field === "supabase_url" && isTrouble("starting"))
      return said({
        ok: false,
        message: "Something answers there, and it is not well just now. Try again in a minute.",
      });
    // (The keys of the demo say what they are.)
    if (typed.field === "service_role_key" && value.endsWith(".anon"))
      return said({
        ok: false,
        message: "That is the publishable key again. The secret key is the other one.",
      });
    return said({ ok: true, message: "" });
  },
  "POST /setup/connect": () => {
    const wrong = isTrouble("key");
    const checks = [
      check("url", true),
      check("auth", true),
      check("rest", true),
      check("service", !wrong, KEY_REFUSED),
      check("live", !server.troubles.includes("quiet")),
    ];
    if (!wrong) server.stage = "database";
    return said({ ok: !wrong, checks, state: state() });
  },
  "GET /connection": () =>
    said(
      {
        supabase_url: "https://supabase.example",
        reachable: server.wrong !== "service",
        answered_ms: server.wrong === "service" ? null : 38 + Math.floor(Math.random() * 30),
        schema_version: LATEST - server.behind,
        latest_version: LATEST,
        updates: server.byItself ? "pg-meta" : "manual",
        secret_from: "file",
        reset_passcode_set: server.reset,
      },
      200,
      { date: new Date().toUTCString() },
    ),
  "POST /connection/test": () => {
    const { wrong } = server;
    const checks = [
      check("url", true),
      check("auth", true),
      check("rest", true),
      check("service", wrong !== "service", KEY_REFUSED),
      ...(wrong === "service" ? [] : [check("live", wrong !== "live", NOT_LIVE)]),
    ];
    return said({ ok: !wrong, checks });
  },
  "GET /setup/sql": () => new Response(SQL),
  "POST /setup/migrate": () => {
    // The tables of a Feed that is in use, which are brought up to date.
    if (server.stage === "complete") {
      const ok = server.byItself || !isTrouble("tables");
      const applied = ok ? Array.from({ length: server.behind }, (_, i) => LATEST - i) : [];
      if (ok) server.behind = 0;
      return said({
        ok,
        method: server.byItself ? "pg-meta" : "manual",
        applied,
        schema_version: LATEST - server.behind,
        latest_version: LATEST,
        message: ok ? "" : "The tables are not up to date yet. Run the SQL again.",
        state: state(),
      });
    }
    const manual = isTrouble("tables");
    if (!manual) server.stage = "passcode";
    return said({
      ok: !manual,
      method: manual ? "manual" : "pg-meta",
      applied: [],
      schema_version: 1,
      latest_version: 1,
      message: "",
      state: state(),
    });
  },
  "POST /setup/passcode": ({ passcode: chosen }) => {
    passcode.now = chosen as string;
    server.stage = "complete";
    return said({ ok: true, state: state() });
  },
};

/**
 * The browser's own window for a passkey is not the app's, and what it makes is kept for good: in the
 * demo it is as if somebody had looked at their phone.
 */
export const lookedAt = {
  create: () => looked(),
  get: () => looked(server.passkeys[0]?.id),
};
const looked = async (id = "demo") => {
  await new Promise((done) => setTimeout(done, 700));
  return { id, type: "public-key", response: {}, getClientExtensionResults: () => ({}) };
};

/** What only the worker knows: the thoughts. */
export type AskWorker = (what: "total" | "revisions" | "sketch", id?: string) => Promise<unknown>;

async function answer(ask: AskWorker, url: URL, init: RequestInit = {}): Promise<Response> {
  await new Promise((done) => setTimeout(done, server.slow));
  if (server.away) throw new TypeError("The demo's server is away.");
  if (url.origin !== location.origin) {
    const id = /eq\.([0-9a-f-]+)/.exec(url.search)?.[1];
    if (init.method === "HEAD")
      return said(null, 200, { "content-range": `*/${(await ask("total")) as number}` });
    if (url.pathname.endsWith("/fd_thought_revisions")) return said(await ask("revisions", id));
    if (url.pathname.endsWith("/fd_sketches")) return said(await ask("sketch", id));
    return refused(404, "not_found", "The demo has nothing there.");
  }
  const [, path = "", id = ""] =
    /^\/api\/v1(\/[a-z-]+(?:\/[a-z-]+){0,2}?)(?:\/([0-9a-f-]{36}))?$/.exec(url.pathname) ?? [];
  const route = ROUTES[`${init.method ?? "GET"} ${path}`];
  if (!route) return refused(404, "not_found", "The demo has nothing there.");
  return route(typeof init.body === "string" ? (JSON.parse(init.body) as Said) : {}, id);
}

/** From now on what the page asks a server for is answered here. See `DEMO_SCRIPT`. */
export function serve(ask: AskWorker): void {
  (window as unknown as { __demo?: (serves: unknown) => void }).__demo?.(
    (url: URL, init?: RequestInit) => answer(ask, url, init),
  );
}
