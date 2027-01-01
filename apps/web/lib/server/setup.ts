import type { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import type { CheckFieldRequest, FieldCheck, SetupState } from "@feed/shared/api";
import { connect, LATEST_SCHEMA_VERSION, runMigrations, runMigrationsWith } from "@feed/db";
import {
  type EffectiveConfig,
  getConfig,
  readStoredConfig,
  type StoredConfig,
  updateStoredConfig,
} from "./config";
import { DecryptError } from "./crypto";
import { ApiError } from "./http";
import { endSession, everyDeviceLeaves } from "./leaving";
import { clearLockout } from "./lockout";
import { passkeyIds } from "./passkeys";
import { hashPasscode, isPasscode, shapeOf } from "./passcode";
import { adminClient, decodeJwt, statelessClient } from "./supabase";
import { away } from "./rows";
import { normalizeSupabaseUrl } from "./url";

export const OWNER_EMAIL = "owner@feed.local";

type Connected = EffectiveConfig & {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
};

export function requireSupabase(): Connected {
  const c = getConfig();
  if (!c.supabaseUrl || !c.supabaseAnonKey || !c.supabaseServiceRoleKey) {
    throw new ApiError("bad_request", "Connect Supabase first.");
  }
  return c as Connected;
}

/** What `/setup/state` reports. Never throws: an unreadable configuration is a state too. */
export function setupState(req?: NextRequest): SetupState {
  try {
    const c = getConfig();
    return {
      stage: c.stage,
      unreadable: false,
      from_env: {
        supabase_url: c.fromEnv.supabaseUrl,
        anon_key: c.fromEnv.anonKey,
        service_role_key: c.fromEnv.serviceRoleKey,
        database_url: c.fromEnv.databaseUrl,
      },
      passcode: c.passcodeHash ? c.passcodeShape : null,
      passcode_version: c.passcodeVersion,
      passkeys: req ? passkeyIds(req) : [],
    };
  } catch (err) {
    if (!(err instanceof DecryptError)) throw err;
    return {
      stage: "connect",
      unreadable: true,
      from_env: {
        supabase_url: false,
        anon_key: false,
        service_role_key: false,
        database_url: false,
      },
      passcode: null,
      passcode_version: 0,
      passkeys: [],
    };
  }
}

// ── the connection ─────────────────────────────────────────────────────────
export interface Check {
  /** `live`: whether changes are told as they happen. Feed works without it, and says so. */
  id: "url" | "auth" | "rest" | "service" | "live";
  label: string;
  ok: boolean;
  message: string;
}

async function get(
  url: string,
  key: string,
): Promise<{ status: number; body: string } | { error: string }> {
  try {
    const res = await fetch(url, {
      headers: key ? { apikey: key, Authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    // (Cut off half way, it is as good as a gateway's own word that what is behind it is unwell.)
    const body = await res.text().catch(() => undefined);
    return body === undefined
      ? { status: 502, body: "" }
      : { status: res.status, body: body.slice(0, 2000) };
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    return { error: e.name === "TimeoutError" ? "timed out" : (e.cause?.code ?? e.message) };
  }
}

/** Whether what answered at `/auth/v1/health` is a Supabase: it says so, or that it wants a key first. */
const isSupabase = ({ status, body }: { status: number; body: string }) =>
  status === 200 ? body.includes("GoTrue") : status !== 404 && status < 500;
/** Whether it is there, and has no answer now: it is busy, or it is still starting. That says nothing of a key. */
const isUnwell = ({ status }: { status: number }) => status === 429 || status >= 500;
const UNWELL = "Something answers there, and it is not well just now. Try again in a minute.";
const NOT_SUPABASE = "Something answers there, and it is not a Supabase.";
const NOTHING = "Nothing answers there. Is it written right, and can this server reach it?";
/** Whether a Postgres can be reached with this. */
async function checkDatabase(url: string): Promise<string | undefined> {
  if (!/^postgres(ql)?:\/\/\S+@\S+/.test(url))
    return "That is not a connection string. It looks like postgresql://postgres:…@host:5432/postgres.";
  try {
    const pg = await connect(url);
    await pg.end().catch(() => {});
    return undefined;
  } catch {
    return "Postgres does not answer to it. Is the password right, and can this server reach it?";
  }
}

/** What Supabase calls the two keys. (Until 2027 they were "anon" and "service_role", as their roles still are.) */
const NAMES: Record<string, string> = { anon: "publishable", service_role: "secret" };
function roleOf(key: string): string | null {
  if (key.startsWith("sb_publishable_")) return "anon";
  if (key.startsWith("sb_secret_")) return "service_role";
  const role = decodeJwt(key)?.role;
  return typeof role === "string" ? role : null;
}

/** Checks a Supabase connection the way the wizard reports it: one plain result per check. */
export async function probeSupabase(input: {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}): Promise<Check[]> {
  const checks: Check[] = [];
  const url = normalizeSupabaseUrl(input.url);
  if (!url) {
    return [
      {
        id: "url",
        label: "Supabase URL",
        ok: false,
        message: "That is not an address. It looks like https://database.example.com.",
      },
    ];
  }
  const health = await get(`${url}/auth/v1/health`, input.anonKey);
  if ("error" in health) {
    return [
      {
        id: "url",
        label: "Supabase URL",
        ok: false,
        message: NOTHING,
      },
    ];
  }
  if (isUnwell(health)) return [{ id: "url", label: "Supabase URL", ok: false, message: UNWELL }];
  if (!isSupabase(health))
    return [{ id: "url", label: "Supabase URL", ok: false, message: NOT_SUPABASE }];
  checks.push({ id: "url", label: "Supabase URL", ok: true, message: `Reached ${url}.` });
  const anonRole = roleOf(input.anonKey);
  checks.push(
    health.status === 200 && anonRole === "anon"
      ? {
          id: "auth",
          label: "Publishable key",
          ok: true,
          message: "The auth service answers to the publishable key.",
        }
      : {
          id: "auth",
          label: "Publishable key",
          ok: false,
          message:
            anonRole && anonRole !== "anon"
              ? `That is the ${NAMES[anonRole] ?? anonRole} key. The publishable key goes here.`
              : `The auth service did not accept the publishable key (HTTP ${health.status}). Copy it again from your Supabase settings.`,
        },
  );
  const serviceRole = roleOf(input.serviceRoleKey);
  if (serviceRole !== "service_role") {
    checks.push({
      id: "service",
      label: "Secret key",
      ok: false,
      message: serviceRole
        ? `That is the ${NAMES[serviceRole] ?? serviceRole} key. The secret key goes here.`
        : "That does not look like a secret key.",
    });
    return checks;
  }
  const rest = await get(`${url}/rest/v1/`, input.serviceRoleKey);
  checks.push(
    "status" in rest && rest.status === 200
      ? { id: "rest", label: "Database API", ok: true, message: "The database API answers." }
      : {
          id: "rest",
          label: "Database API",
          ok: false,
          message: `The database API did not answer (${"error" in rest ? rest.error : `HTTP ${rest.status}`}).`,
        },
  );
  const users = await get(`${url}/auth/v1/admin/users?per_page=1`, input.serviceRoleKey);
  checks.push(
    "status" in users && users.status === 200
      ? {
          id: "service",
          label: "Secret key",
          ok: true,
          message: "The secret key is accepted.",
        }
      : {
          id: "service",
          label: "Secret key",
          ok: false,
          message:
            "error" in users || isUnwell(users)
              ? UNWELL
              : "The secret key was refused. Copy it again from your Supabase settings.",
        },
  );
  const live = await answersLive(url, input.anonKey);
  checks.push({
    id: "live",
    label: "Live updates",
    ok: live,
    message: live
      ? "Changes are told as they happen."
      : "Your Supabase does not tell of changes as they happen. Feed asks every thirty seconds instead.",
  });
  return checks;
}

/** Looks at one field as it is left. What takes another one that is not there yet is not told. */
export async function checkField(asked: CheckFieldRequest): Promise<FieldCheck> {
  const now = getConfig();
  const url = normalizeSupabaseUrl(asked.supabase_url || (now.supabaseUrl ?? ""));
  const wrong = (message: string): FieldCheck => ({ ok: false, message });
  if (asked.field === "supabase_url") {
    if (!url) return wrong("That is not an address. It looks like https://database.example.com.");
    // (It wants a key before it says anything, and that is an answer.)
    const answer = await get(`${url}/auth/v1/health`, asked.anon_key ?? "");
    if ("error" in answer) return wrong(NOTHING);
    if (isUnwell(answer)) return wrong(UNWELL);
    return isSupabase(answer) ? { ok: true, message: "" } : wrong(NOT_SUPABASE);
  }
  if (asked.field === "database_url") {
    const said = await checkDatabase(asked.database_url ?? "");
    return said ? wrong(said) : { ok: true, message: "" };
  }
  const isAnon = asked.field === "anon_key";
  const key = (isAnon ? asked.anon_key : asked.service_role_key) ?? "";
  const [wanted, other] = isAnon ? ["anon", "service_role"] : ["service_role", "anon"];
  const role = roleOf(key);
  if (role === other)
    return wrong(
      `That is the ${NAMES[other]} key${key === (isAnon ? asked.service_role_key : asked.anon_key) ? " again" : ""}. The ${NAMES[wanted]} key is the other one.`,
    );
  if (role !== wanted)
    return wrong(`That does not look like ${isAnon ? "a publishable" : "a secret"} key.`);
  if (!url) return { ok: null, message: "" };
  const answer = await get(
    isAnon ? `${url}/auth/v1/health` : `${url}/auth/v1/admin/users?per_page=1`,
    key,
  );
  // Nothing is said of a key that could not be tried.
  if ("error" in answer || isUnwell(answer)) return { ok: null, message: "" };
  return answer.status === 200
    ? { ok: true, message: "" }
    : wrong("It was refused. Copy it again from your Supabase settings.");
}

/** Whether Supabase Realtime lets a channel be joined. */
function answersLive(url: string, anonKey: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new WebSocket(
      `${url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`,
    );
    const timer = setTimeout(() => done(false), 5000);
    const done = (answered: boolean) => {
      clearTimeout(timer);
      socket.close();
      resolve(answered);
    };
    socket.onopen = () =>
      socket.send(
        JSON.stringify({ topic: "realtime:feed-setup", event: "phx_join", payload: {}, ref: "1" }),
      );
    socket.onmessage = (message) => {
      const { event, payload } = JSON.parse(String(message.data)) as {
        event?: string;
        payload?: { status?: string };
      };
      if (event === "phx_reply") done(payload?.status === "ok");
    };
    socket.onerror = () => done(false);
  });
}

/** Everything Feed cannot do without. */
const passes = (checks: Check[]) => checks.every((check) => check.ok || check.id === "live");

/** Checks the connection and, when every check passes, saves it. Values set by the environment are kept. */
export async function saveConnection(input: {
  supabase_url?: string;
  anon_key?: string;
  service_role_key?: string;
  database_url?: string;
}): Promise<{ ok: boolean; checks: Check[] }> {
  const now = getConfig();
  const candidate = {
    url: now.fromEnv.supabaseUrl
      ? (now.supabaseUrl ?? "")
      : (input.supabase_url ?? now.supabaseUrl ?? ""),
    anonKey: now.fromEnv.anonKey
      ? (now.supabaseAnonKey ?? "")
      : (input.anon_key ?? now.supabaseAnonKey ?? ""),
    serviceRoleKey: now.fromEnv.serviceRoleKey
      ? (now.supabaseServiceRoleKey ?? "")
      : (input.service_role_key ?? now.supabaseServiceRoleKey ?? ""),
  };
  const checks = await probeSupabase(candidate);
  const databaseUrl = now.fromEnv.databaseUrl
    ? now.databaseUrl
    : input.database_url || now.databaseUrl;
  if (databaseUrl && !now.fromEnv.databaseUrl && passes(checks)) {
    const said = await checkDatabase(databaseUrl);
    if (said) checks.push({ id: "rest", label: "Postgres connection", ok: false, message: said });
  }
  const ok = passes(checks);
  if (ok) {
    const stored = readStoredConfig();
    const url = normalizeSupabaseUrl(candidate.url);
    // Another Supabase is another database: its schema has not been seen yet.
    const moved = stored?.supabaseUrl !== url;
    updateStoredConfig({
      supabaseUrl: url,
      supabaseAnonKey: candidate.anonKey,
      supabaseServiceRoleKey: candidate.serviceRoleKey,
      databaseUrl: now.fromEnv.databaseUrl ? (stored?.databaseUrl ?? null) : (databaseUrl ?? null),
      ...(moved ? { schemaVerified: false } : {}),
    });
  }
  return { ok, checks };
}

// ── the database ───────────────────────────────────────────────────────────
function serviceHeaders(key: string): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

/** Runs SQL through the pg-meta endpoint that a self-hosted Supabase offers the service role. */
export async function pgMetaQuery(sql: string): Promise<unknown> {
  const c = requireSupabase();
  const res = await fetch(`${c.supabaseUrl}/pg/query`, {
    method: "POST",
    headers: serviceHeaders(c.supabaseServiceRoleKey),
    body: JSON.stringify({ query: sql }),
    cache: "no-store",
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { message?: string; error?: string };
      message = parsed.message ?? parsed.error ?? message;
    } catch {
      // Keep the raw text.
    }
    throw new Error(`pg-meta HTTP ${res.status}: ${message}`);
  }
  return text ? JSON.parse(text) : null;
}

/**
 * Runs one statement as the database's owner, by whichever way in this instance has: the
 * Postgres connection string, or pg-meta. Null when it has neither. The statement carries no
 * parameters, so callers put in nothing but values they have checked.
 */
export async function runSql(sql: string): Promise<unknown[] | null> {
  const c = requireSupabase();
  if (c.databaseUrl) {
    const pg = await connect(c.databaseUrl);
    try {
      return (await pg.query(sql)).rows;
    } finally {
      await pg.end().catch(() => {});
    }
  }
  try {
    return ((await pgMetaQuery(sql)) as unknown[] | null) ?? [];
  } catch {
    return null;
  }
}

/** The applied schema version, read through PostgREST with the service role. Null when the table is missing. */
export async function readSchemaVersion(): Promise<number | null> {
  const c = requireSupabase();
  const res = await fetch(
    `${c.supabaseUrl}/rest/v1/fd_schema_version?select=version&order=version.desc&limit=1`,
    {
      headers: serviceHeaders(c.supabaseServiceRoleKey),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    // PostgREST reports a missing relation, or a stale schema cache, as PGRST205 or 42P01.
    if (/PGRST205|42P01|schema cache/i.test(await res.text())) return null;
    throw new ApiError(
      "upstream_error",
      `Supabase answered HTTP ${res.status} while checking the schema.`,
    );
  }
  const rows = (await res.json()) as { version: number }[];
  return rows[0]?.version ?? 0;
}

export interface MigrateOutcome {
  ok: boolean;
  method: "connection" | "pg-meta" | "manual";
  applied: number[];
  schemaVersion: number;
  message: string;
}

/**
 * Brings the database up to date: over the Postgres connection string, else through pg-meta.
 * With neither, the owner pastes the SQL, and this checks that they have.
 */
export async function migrate(): Promise<MigrateOutcome> {
  const c = requireSupabase();
  const done = (outcome: Omit<MigrateOutcome, "message"> & { error?: string }): MigrateOutcome => {
    // Once setup is finished a failed check never takes the instance out of service: the
    // database may be briefly unreachable, or one update behind.
    if (outcome.ok && !readStoredConfig()?.schemaVerified)
      updateStoredConfig({ schemaVerified: true });
    return {
      ...outcome,
      message: outcome.ok
        ? `The database is ready (schema version ${outcome.schemaVersion}).`
        : (outcome.error ?? "The database is not ready."),
    };
  };
  if (c.databaseUrl) {
    const result = await runMigrations(c.databaseUrl);
    return done({
      ok: result.ok,
      method: "connection",
      applied: result.applied,
      schemaVersion: result.schemaVersion,
      error: result.error,
    });
  }
  const viaMeta = await pgMetaQuery("select 1 as ok").then(
    () => true,
    () => false,
  );
  if (viaMeta) {
    const result = await runMigrationsWith(pgMetaQuery, async () =>
      (
        (await pgMetaQuery("select version from public.fd_schema_version order by version")) as {
          version: number;
        }[]
      ).map((r) => r.version),
    );
    return done({
      ok: result.ok,
      method: "pg-meta",
      applied: result.applied,
      schemaVersion: result.schemaVersion,
      error: result.error,
    });
  }
  let version = await readSchemaVersion();
  if (version === null) {
    // PostgREST caches the schema; give it a moment after the SQL was pasted.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    version = await readSchemaVersion();
  }
  return done({
    ok: version !== null && version >= LATEST_SCHEMA_VERSION,
    method: "manual",
    applied: [],
    schemaVersion: version ?? 0,
    error:
      version === null
        ? "Feed's tables were not found. Run the SQL in your Supabase SQL editor, then check again."
        : `The database is at schema version ${version}; version ${LATEST_SCHEMA_VERSION} is needed. Run the SQL again.`,
  });
}

// ── the owner and the passcode ─────────────────────────────────────────────
function newPassword(): string {
  return randomBytes(48).toString("base64url").slice(0, 64);
}

async function findOwner(): Promise<string | null> {
  const admin = adminClient(requireSupabase());
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error)
      throw new ApiError("upstream_error", `Could not look up the owner account: ${error.message}`);
    const hit = data.users.find((user) => user.email === OWNER_EMAIL);
    if (hit) return hit.id;
    if (data.users.length < 200) break;
  }
  return null;
}

/** Creates the hidden owner, or gives it a new password. The password exists only in the encrypted configuration. */
async function ensureOwner(): Promise<Pick<StoredConfig, "ownerUserId" | "ownerPassword">> {
  const admin = adminClient(requireSupabase());
  const password = newPassword();
  const rekey = async (id: string) => {
    const { data, error } = await admin.auth.admin.updateUserById(id, {
      password,
      email_confirm: true,
    });
    return error ?? (data.user.id === id ? null : away());
  };

  const known = readStoredConfig()?.ownerUserId ?? null;
  if (known) {
    const error = await rekey(known);
    if (!error) return { ownerUserId: known, ownerPassword: password };
    if (!/not found/i.test(error.message)) {
      throw new ApiError("upstream_error", `Could not update the owner account: ${error.message}`);
    }
  }
  const created = await admin.auth.admin.createUser({
    email: OWNER_EMAIL,
    password,
    email_confirm: true,
    user_metadata: { feed: "owner" },
  });
  if (created.data.user?.id) return { ownerUserId: created.data.user.id, ownerPassword: password };
  // The account is already there, for example after /data was lost: take it over.
  if (/already|exists|registered/i.test(created.error?.message ?? "")) {
    const existing = await findOwner();
    if (existing) {
      const error = await rekey(existing);
      if (!error) return { ownerUserId: existing, ownerPassword: password };
      throw new ApiError("upstream_error", `Could not update the owner account: ${error.message}`);
    }
  }
  throw new ApiError(
    "upstream_error",
    `Could not create the owner account: ${created.error?.message ?? "unknown error"}`,
  );
}

/** Ends every session the owner has, on every device. */
async function endEverySession(password: string): Promise<void> {
  // The auth server ends sessions for the bearer of one: sign in once more, and end them all.
  const { data } = await statelessClient(requireSupabase()).auth.signInWithPassword({
    email: OWNER_EMAIL,
    password,
  });
  if (!data.session) throw away();
  await endSession(data.session.access_token, "global");
}

export function passcodeProblem(passcode: string, confirm: string): string | null {
  if (!isPasscode(passcode)) return "A passcode is six to twelve digits.";
  if (passcode !== confirm) return "The two passcodes are not the same.";
  return null;
}

/** The last step of setup, and where RESET_PASSCODE lands. Re-keys the owner, which signs every device out. */
export async function createPasscode(passcode: string, confirm: string): Promise<void> {
  const c = getConfig();
  if (c.stage === "connect" || c.stage === "database")
    throw new ApiError("bad_request", "Finish connecting the database first.");
  if (c.stage === "complete")
    throw new ApiError("forbidden", "A passcode is already set. Change it in Settings.");
  const problem = passcodeProblem(passcode, confirm);
  if (problem) throw new ApiError("bad_request", problem);

  const owner = await ensureOwner();
  const again = c.setupCompletedAt !== null;
  // Every device is signed out. Until that is done there is no new passcode, and it is tried again.
  if (again) {
    updateStoredConfig(owner);
    await everyDeviceLeaves(owner.ownerUserId as string);
    await endEverySession(owner.ownerPassword as string);
  }
  updateStoredConfig({
    ...owner,
    passcodeHash: await hashPasscode(passcode),
    passcodeShape: shapeOf(passcode),
    passcodeVersion: c.passcodeVersion + 1,
    setupCompletedAt: c.setupCompletedAt ?? new Date().toISOString(),
  });
  clearLockout();
  if (again) {
    await adminClient(requireSupabase())
      .from("fd_auth_events")
      .insert({ user_id: owner.ownerUserId, kind: "passcode_reset" });
  }
}
