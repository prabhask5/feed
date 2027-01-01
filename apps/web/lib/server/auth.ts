import { randomBytes } from "node:crypto";
import type { Access } from "@feed/local/supabase";
import type {
  AddPasskeyRequest,
  ApiToken,
  ClientSession,
  Device,
  PasscodeRequest,
  Passkey,
  PasskeyRequest,
  Session,
} from "@feed/shared/api";
import { type AuthError, isAuthSessionMissingError } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { getConfig, type ReadyConfig, requireConfig, updateStoredConfig } from "./config";
import { AUTH_COOKIE, DEVICE_COOKIE } from "./cookies";
import { ApiError, body, clientIp, isSecure, json, limit, MAX_BODY_BYTES, unchecked } from "./http";
import { deviceLeaves, endSession, everyDeviceLeaves } from "./leaving";
import { clearLockout, readLockout, recordFailure, remainingLockMs } from "./lockout";
import { hashPasscode, LONGEST, sha256, shapeOf, verifyPasscode } from "./passcode";
import { addPasskey, checkPasskey, removePasskey } from "./passkeys";
import { forget, forgetAll, keep, KEPT_FOR_S, tokenOf } from "./sessions";
import { away as tokensAway, rowsFrom, rowsOf } from "./rows";
import { OWNER_EMAIL, passcodeProblem, runSql } from "./setup";
import { adminClient, type Db, decodeJwt, statelessClient, tokenClient } from "./supabase";

type AuthEvent =
  | "passcode_success"
  | "passcode_failure"
  | "passcode_locked"
  | "passcode_changed"
  | "passkey_success"
  | "passkey_failure"
  | "passkey_added"
  | "passkey_removed"
  | "signed_out"
  | "signed_out_everywhere"
  | "device_revoked"
  | "token_created"
  | "token_revoked";

/** Adds a line to the sign-in log. A log that cannot be written never fails the request. */
async function logEvent(
  kind: AuthEvent,
  req: NextRequest,
  deviceKind: string | null = null,
): Promise<void> {
  try {
    const config = requireConfig();
    await adminClient(config)
      .from("fd_auth_events")
      .insert({ user_id: config.ownerUserId, kind, device_kind: deviceKind, ip: clientIp(req) });
  } catch (err) {
    console.warn("[auth] could not record the event", err);
  }
}

// ── the passcode ───────────────────────────────────────────────────────────
function lockedError(ms: number): ApiError {
  const seconds = Math.ceil(ms / 1000);
  const wait = seconds >= 120 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
  return new ApiError("locked", `Too many attempts. Try again in ${wait}.`, seconds);
}

/** How many times a minute one address may try the passcode, on top of the lockout that counts every address together. */
const PASSCODE_PER_MINUTE = 30;

/** `hash`: what it was held against. */
type Tried = { kind: "ok"; hash: string } | { kind: "locked" | "failed"; ms: number };
/** Throws when whoever tries may not any more: then nothing is looked at, or nothing of it counts. */
type Stands = () => Promise<void>;

/**
 * Passcodes are tried one at a time, and changed in the same line. It is one for the whole process, which
 * is the only one: a route may be a bundle of its own, with modules of its own.
 */
interface Line {
  last: Promise<unknown>;
  /** Until then Supabase is taken to be away, as somebody in the line has just found it. */
  away: number;
}
declare global {
  var __feedPasscodes: Line | undefined;
}
const line = (globalThis.__feedPasscodes ??= { last: Promise.resolve(), away: 0 });
/** For how long those behind such a one are told the same at once, and don't each wait for it again. */
const AWAY_MS = 2_000;

function inLine<T>(work: () => Promise<T>): Promise<T> {
  const turn = line.last.then(work);
  line.last = turn.catch(() => undefined);
  return turn;
}

/** Asks in the line, where everybody waits behind it: the page where one signs in, too. */
async function askInLine(stands: Stands): Promise<void> {
  if (Date.now() < line.away) throw tokensAway();
  await stands().catch((error: unknown) => {
    if (error instanceof ApiError && error.code === "upstream_error")
      line.away = Date.now() + AWAY_MS;
    throw error;
  });
}

/** Looks at a passcode under the lockout, which counts everybody's tries together. */
async function tryPasscode(
  req: NextRequest,
  passcode: string,
  deviceKind: string | null,
  stands?: Stands,
): Promise<Tried> {
  limit(req, "passcode", PASSCODE_PER_MINUTE);
  requireConfig();
  const waits = (): Tried | null => {
    const ms = remainingLockMs(readLockout(), Date.now());
    return ms > 0 ? { kind: "locked", ms } : null;
  };
  // The lock is read before the (slow) hash and written after it, so tries sent together would all be
  // looked at before any of them counted. In a line, five are five, however they arrive. While all have to
  // wait nobody stands in it.
  const outcome =
    waits() ??
    (await inLine(async (): Promise<Tried> => {
      const waiting = waits();
      if (waiting) return waiting;
      if (stands) await askInLine(stands);
      // Read here and not before: it may have been changed, or taken away, meanwhile.
      const config = requireConfig();
      const ok =
        passcode.length <= LONGEST && (await verifyPasscode(config.passcodeHash, passcode));
      if (stands) await askInLine(stands);
      if (!ok) return { kind: "failed", ms: remainingLockMs(recordFailure(), Date.now()) };
      clearLockout();
      return { kind: "ok", hash: config.passcodeHash };
    }));
  // (Nobody waits behind this look.)
  if (outcome.kind === "locked") {
    await stands?.();
    await logEvent("passcode_locked", req, deviceKind);
  }
  if (outcome.kind === "failed") await logEvent("passcode_failure", req, deviceKind);
  return outcome;
}

const notThatOne = () => new ApiError("unauthorized", "That passcode didn't work. Try again.");

/**
 * Checks one for signing in. The caller learns only that it did not work, or how long to wait. Answers the
 * hash it was held against.
 */
export async function checkPasscode(
  req: NextRequest,
  passcode: string,
  deviceKind: string | null = null,
): Promise<string> {
  const outcome = await tryPasscode(req, passcode, deviceKind);
  if (outcome.kind === "ok") return outcome.hash;
  throw outcome.ms > 0 ? lockedError(outcome.ms) : notThatOne();
}

/** Too many from one address, right or wrong: to an app with a token that is the same wait. */
const asWait = (error: unknown): unknown =>
  error instanceof ApiError && error.code === "rate_limited"
    ? new ApiError("wait", error.message, error.retryAfterSeconds, false)
    : error;

/**
 * The passcode beside an API token. Its answers are words of their own and never a 401, which tells an
 * app that its token is no good any more. Answers the hash it was held against.
 */
async function checkProof(req: NextRequest, proof: unknown, stands: Stands): Promise<string> {
  const passcode = (proof as { passcode?: unknown } | null | undefined)?.passcode;
  if (typeof passcode !== "string" || !passcode)
    throw new ApiError("needs_proof", "This needs your passcode.");
  const outcome = await tryPasscode(req, passcode, null, stands).catch((error: unknown) => {
    throw asWait(error);
  });
  if (outcome.kind === "ok") return outcome.hash;
  if (outcome.ms > 0) {
    const { message, retryAfterSeconds } = lockedError(outcome.ms);
    throw new ApiError("wait", message, retryAfterSeconds, outcome.kind === "failed");
  }
  throw new ApiError("wrong_passcode", "Not that one.");
}

/** What the passcode that somebody showed was held against, and for a token, whether it is there still. */
interface Shown {
  hash: string;
  stands?: Stands;
}

/**
 * Whoever asks has shown the passcode there is. Nobody is signed out, and Supabase hears nothing of it.
 * It is written in the line where passcodes are tried, and only while the one that was shown is still the
 * one there is: of two at once the second has shown an old one.
 */
export async function changePasscode(
  req: NextRequest,
  { hash, stands }: Shown,
  passcode: string,
  confirm: string,
): Promise<void> {
  const problem = passcodeProblem(passcode, confirm);
  if (problem) throw new ApiError("bad_request", problem);
  const passcodeHash = await hashPasscode(passcode);
  const done = await inLine(async () => {
    // (It may have been stopped while it stood in the line.)
    if (stands) await askInLine(stands);
    const config = requireConfig();
    if (config.passcodeHash !== hash) return false;
    updateStoredConfig({
      passcodeHash,
      passcodeShape: shapeOf(passcode),
      passcodeVersion: config.passcodeVersion + 1,
    });
    return true;
  });
  if (!done) throw stands ? new ApiError("wrong_passcode", "Not that one.") : notThatOne();
  await logEvent("passcode_changed", req);
}

// ── sessions ───────────────────────────────────────────────────────────────
/** A session of the hidden owner, as the server holds it. */
export interface Held {
  accessToken: string;
  refreshToken: string;
  /** Epoch seconds. */
  expiresAt: number;
  sessionId: string | null;
}

const SESSION_EXPIRED = "Your session has ended. Enter your passcode again.";
/** A token with less than this left is replaced. */
const FRESH_FOR_S = 300;

/** The browsers' sessions, by the key in each one's cookie, so that a page load does not spend a refresh. */
const held = new Map<string, Held>();
/** Refreshes go one at a time. */
let refreshQueue: Promise<unknown> = Promise.resolve();

function toHeld(session: {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in: number;
}): Held {
  const claims = decodeJwt(session.access_token);
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
    sessionId: typeof claims?.session_id === "string" ? claims.session_id : null,
  };
}

const fresh = (session: Held | undefined): session is Held =>
  session !== undefined && session.expiresAt - Date.now() / 1000 > FRESH_FOR_S;

/** What the auth server says of a session that is over. */
const OVER = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_expired",
  "user_not_found",
  "user_banned",
  // What is not a refresh token at all.
  "validation_failed",
]);
/**
 * Why a session could not be renewed. Only the auth server's own word ends it. A limit that was
 * reached, or a gateway that answers for a Supabase that is starting, is a reason to ask again.
 */
function unrenewed(error: AuthError | null): ApiError {
  const over = error?.code
    ? OVER.has(error.code)
    : // What supabase-js makes of "session_not_found", which it gives without its code.
      isAuthSessionMissingError(error) ||
      (error?.status === 400 && /refresh token/i.test(error.message));
  return over
    ? new ApiError("unauthorized", SESSION_EXPIRED)
    : new ApiError("upstream_error", "Could not reach Supabase. Try again in a moment.");
}

/**
 * Renews the session of the browser with this key. A key this server does not know is a refresh
 * token: what a browser held before the server kept them.
 */
async function refresh(config: ReadyConfig, key: string): Promise<Held> {
  const run = refreshQueue.then(async () => {
    const now = held.get(key);
    if (fresh(now)) return now;
    const { data, error } = await statelessClient(config).auth.refreshSession({
      refresh_token: tokenOf(key) ?? key,
    });
    if (error || !data.session) {
      const why = unrenewed(error);
      if (why.code === "unauthorized") {
        held.delete(key);
        forget({ key });
      }
      throw why;
    }
    if (data.user?.id !== config.ownerUserId) throw new ApiError("unauthorized", SESSION_EXPIRED);
    return hold(key, toHeld(data.session));
  });
  refreshQueue = run.catch(() => null);
  return run;
}
function hold(key: string, session: Held): Held {
  keep(key, session.refreshToken, session.sessionId);
  held.set(key, session);
  return session;
}

/** A new session for a client that keeps its own tokens (spec 22). The refresh token it sent is spent. */
export async function refreshFor(refreshToken: string): Promise<Held> {
  const config = requireConfig();
  const { data, error } = await statelessClient(config).auth.refreshSession({
    refresh_token: refreshToken,
  });
  if (error || !data.session) throw unrenewed(error);
  if (data.user?.id !== config.ownerUserId) throw new ApiError("unauthorized", SESSION_EXPIRED);
  return toHeld(data.session);
}

/** Ends the session a bearer token is of, and takes its device off the list (spec 22). */
export async function signOutBearer(req: NextRequest, caller: Caller): Promise<void> {
  if (caller.sessionId) await deviceLeaves(caller.sessionId);
  // Last: whoever has no session any more cannot ask for the rest.
  await endSession(caller.token, "local");
  await logEvent("signed_out", req);
}

/** The session of the browser that sent this request, refreshed when it is about to run out. */
export async function browserSession(
  req: NextRequest,
): Promise<{ session: Held; key: string; renewed: boolean }> {
  const config = requireConfig();
  const key = req.cookies.get(AUTH_COOKIE)?.value;
  if (!key) throw new ApiError("unauthorized", "Enter your passcode to continue.");
  const now = held.get(key);
  return fresh(now)
    ? { session: now, key, renewed: false }
    : { session: await refresh(config, key), key, renewed: true };
}

/** Puts the browser's key, and the device, in cookies that page scripts cannot read. */
export function setSessionCookies(
  req: NextRequest,
  res: NextResponse,
  key: string,
  deviceId?: string | null,
): NextResponse {
  const options = {
    httpOnly: true,
    secure: isSecure(req),
    sameSite: "lax" as const,
    path: "/",
    maxAge: KEPT_FOR_S,
  };
  res.cookies.set(AUTH_COOKIE, key, options);
  if (deviceId) res.cookies.set(DEVICE_COOKIE, deviceId, options);
  return res;
}

export function clearSessionCookies(res: NextResponse): NextResponse {
  res.cookies.delete(AUTH_COOKIE);
  return res;
}

async function ownerSignIn(config: ReadyConfig): Promise<Held> {
  const { data, error } = await statelessClient(config).auth.signInWithPassword({
    email: OWNER_EMAIL,
    password: config.ownerPassword,
  });
  if (error || !data.session) {
    console.error("[auth] the owner could not be signed in", error?.message);
    throw new ApiError(
      "upstream_error",
      "Could not reach Supabase to sign in. Try again in a moment.",
    );
  }
  return toHeld(data.session);
}

async function recordDevice(
  config: ReadyConfig,
  device: PasscodeRequest["device"],
  session: Held,
  existing: string | null,
): Promise<string | null> {
  const admin = adminClient(config);
  const row = {
    name: device.name,
    kind: device.kind,
    auth_session_id: session.sessionId,
    last_seen_at: new Date().toISOString(),
    revoked_at: null,
  };
  if (existing && /^[0-9a-f-]{36}$/.test(existing)) {
    const { data } = await admin
      .from("fd_devices")
      .update(row)
      .eq("id", existing)
      .eq("user_id", config.ownerUserId)
      .select("id")
      .maybeSingle();
    if (data) return data.id as string;
  }
  const { data, error } = await admin
    .from("fd_devices")
    .insert({ ...row, user_id: config.ownerUserId })
    .select("id")
    .single();
  if (error) {
    console.warn("[auth] could not record the device", error.message);
    return null;
  }
  return data.id as string;
}

/** What whoever has just signed in is answered. */
export function welcome(
  req: NextRequest,
  kind: PasscodeRequest["device"]["kind"],
  { session, key, deviceId }: SignedIn,
): NextResponse {
  const config = requireConfig();
  const answer: Session = {
    access_token: session.accessToken,
    expires_at: session.expiresAt,
    user_id: config.ownerUserId,
    device_id: deviceId,
    supabase_url: config.supabaseUrl,
    anon_key: config.supabaseAnonKey,
  };
  // A client that is not a browser keeps its own tokens, and is sent no cookie (spec 22).
  if (kind === "client")
    return json({ ...answer, refresh_token: session.refreshToken } satisfies ClientSession);
  return setSessionCookies(req, json(answer), key, deviceId);
}

interface SignedIn {
  session: Held;
  key: string;
  deviceId: string | null;
}
/** Signs the hidden owner in after a correct passcode. */
export async function signIn(req: NextRequest, body: PasscodeRequest): Promise<SignedIn> {
  await checkPasscode(req, body.passcode, body.device.kind);
  return enter(req, body.device, "passcode_success");
}
/** The same after a passkey. */
export async function signInWithPasskey(req: NextRequest, body: PasskeyRequest): Promise<SignedIn> {
  await checkPasskey(req, body.response).catch(async (error: unknown) => {
    await logEvent("passkey_failure", req, body.device.kind);
    throw error;
  });
  return enter(req, body.device, "passkey_success");
}
async function enter(
  req: NextRequest,
  device: PasscodeRequest["device"],
  how: AuthEvent,
): Promise<SignedIn> {
  const config = requireConfig();
  const session = await ownerSignIn(config);
  // A browser's session is held here, by its key; a client holds its own.
  const key = randomBytes(32).toString("base64url");
  if (device.kind !== "client") hold(key, session);
  const deviceId = await recordDevice(
    config,
    device,
    session,
    req.cookies.get(DEVICE_COOKIE)?.value ?? null,
  );
  await logEvent(how, req, device.kind);
  return { session, key, deviceId };
}

/** Signs one browser out: its session ends at the auth server and its device leaves the list. */
export async function signOut(req: NextRequest): Promise<void> {
  if (!req.cookies.has(AUTH_COOKIE)) return;
  try {
    const { session, key } = await browserSession(req);
    if (session.sessionId) await deviceLeaves(session.sessionId);
    await endSession(session.accessToken, "local");
    held.delete(key);
    forget({ key });
    await logEvent("signed_out", req);
  } catch (err) {
    // A session that has already ended is signed out.
    if (!(err instanceof ApiError && err.code === "unauthorized")) throw err;
  }
}

/**
 * Gives the owner a new password and ends every session on every device. API tokens stay. The password comes
 * late, because the auth server ends the sessions with it, and whoever asks again has none then.
 */
export async function signOutEverywhere(req: NextRequest, token: string): Promise<void> {
  const config = requireConfig();
  const admin = adminClient(config);
  const password = randomBytes(48).toString("base64url").slice(0, 64);
  await everyDeviceLeaves(config.ownerUserId);
  const { data, error } = await admin.auth.admin.updateUserById(config.ownerUserId, { password });
  if (error) throw new ApiError("upstream_error", `Could not re-key the owner: ${error.message}`);
  // One that the auth server has not taken would let nobody in any more.
  if (data.user.id !== config.ownerUserId) throw tokensAway();
  updateStoredConfig({ ownerPassword: password });
  await endSession(token, "global");
  held.clear();
  forgetAll();
  server = null;
  await logEvent("signed_out_everywhere", req);
}

// ── devices ────────────────────────────────────────────────────────────────
export async function listDevices(req: NextRequest, caller: Caller): Promise<Device[]> {
  const config = requireConfig();
  const rows = rowsFrom<{ id: string } & Record<string, unknown>>(
    await adminClient(config)
      .from("fd_devices")
      .select("id, name, kind, last_seen_at, created_at, auth_session_id")
      .eq("user_id", config.ownerUserId)
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false }),
  );
  const mine = req.cookies.get(DEVICE_COOKIE)?.value;
  return rows.map((row) => ({
    id: row.id,
    name: row.name as string,
    kind: row.kind as Device["kind"],
    last_seen_at: new Date(row.last_seen_at as string).toISOString(),
    created_at: new Date(row.created_at as string).toISOString(),
    current:
      row.id === mine || (caller.sessionId !== null && row.auth_session_id === caller.sessionId),
  }));
}

/** Ends one device's session. False when there is no such device. */
export async function revokeDevice(req: NextRequest, deviceId: string): Promise<boolean> {
  const config = requireConfig();
  const admin = adminClient(config);
  const rows = rowsOf(
    await admin
      .from("fd_devices")
      .select("id, auth_session_id")
      .eq("id", deviceId)
      .eq("user_id", config.ownerUserId)
      .is("revoked_at", null),
  );
  if (!rows)
    throw new ApiError("upstream_error", "Could not read the device. Try again in a moment.");
  const [device] = rows;
  if (!device) return false;
  const sessionId = device.auth_session_id as string | null;
  if (sessionId) {
    if (!/^[0-9a-f-]{36}$/.test(sessionId))
      throw new ApiError("internal_error", "The device's session is not an id.");
    // Ending one session of several is not something the auth server's API offers.
    const done = await runSql(
      `with gone as (delete from auth.sessions where id = '${sessionId}' and user_id = '${config.ownerUserId}' returning 1) select count(*)::int as gone from gone`,
    );
    if (done === null) {
      throw new ApiError(
        "conflict",
        "Signing one device out needs the Postgres connection string. Add it to the connection, or sign out everywhere.",
      );
    }
    // It was over already, or it is now; but the database has to have said so.
    if (typeof (done[0] as { gone?: unknown } | undefined)?.gone !== "number") throw tokensAway();
    for (const [key, session] of held) if (session.sessionId === sessionId) held.delete(key);
    forget({ sessionId });
  }
  const gone = rowsOf(
    await admin
      .from("fd_devices")
      .update({ revoked_at: new Date().toISOString(), auth_session_id: null })
      .eq("id", deviceId)
      .select("id"),
  );
  // Its session is over, and it would still stand on the list: asked again, this is done once more.
  if (!gone)
    throw new ApiError(
      "upstream_error",
      "Could not take the device off the list. Try again in a moment.",
    );
  await logEvent("device_revoked", req);
  return true;
}

// ── passkeys ───────────────────────────────────────────────────────────────
export async function addPasskeyOf(req: NextRequest, body: AddPasskeyRequest): Promise<Passkey> {
  const made = await addPasskey(req, body.response, body.name);
  await logEvent("passkey_added", req);
  return made;
}
export async function removePasskeyOf(req: NextRequest, id: string): Promise<boolean> {
  const done = removePasskey(id);
  if (done) await logEvent("passkey_removed", req);
  return done;
}
/** The owner's own session, and no API token, whatever comes with it: for making a passkey, and for saying where Supabase is. */
export async function authenticateOwner(req: NextRequest): Promise<Caller> {
  const caller = await authenticate(req);
  if (caller.via === "session") return caller;
  throw new ApiError("forbidden", "A token cannot do this. Sign in on Feed's own page.");
}

// ── API tokens ─────────────────────────────────────────────────────────────
const TOKEN_PREFIX = "fd_";
const TOKEN_COLUMNS = "id, name, hint, last_used_at, created_at";

function toToken(row: Record<string, unknown>): ApiToken {
  return {
    id: row.id as string,
    name: row.name as string,
    hint: row.hint as string,
    last_used_at: row.last_used_at ? new Date(row.last_used_at as string).toISOString() : null,
    created_at: new Date(row.created_at as string).toISOString(),
  };
}

/** `asks`: the token that wants to know, which is marked. */
export async function listTokens(asks?: string): Promise<ApiToken[]> {
  const config = requireConfig();
  const rows = rowsFrom(
    await adminClient(config)
      .from("fd_api_tokens")
      .select(TOKEN_COLUMNS)
      .eq("user_id", config.ownerUserId)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
  );
  return rows.map((row) => (row.id === asks ? { ...toToken(row), current: true } : toToken(row)));
}

/** Makes a token. Only its SHA-256 is kept, so this is the one time it can be shown. */
export async function createToken(
  req: NextRequest,
  name: string,
): Promise<ApiToken & { token: string }> {
  const config = requireConfig();
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const { data, error } = await adminClient(config)
    .from("fd_api_tokens")
    .insert({
      user_id: config.ownerUserId,
      name,
      token_hash: sha256(token),
      hint: token.slice(0, 7),
    })
    .select(TOKEN_COLUMNS)
    .single();
  if (error) throw new ApiError("upstream_error", `Could not save the token: ${error.message}`);
  // Else it would be shown, and open nothing.
  if (typeof data.id !== "string") throw tokensAway();
  await logEvent("token_created", req);
  return { ...toToken(data), token };
}

export async function revokeToken(req: NextRequest, id: string): Promise<boolean> {
  const config = requireConfig();
  const rows = rowsOf(
    await adminClient(config)
      .from("fd_api_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", config.ownerUserId)
      .is("revoked_at", null)
      .select("id"),
  );
  // It goes on working then, and nobody may take it for stopped.
  if (!rows)
    throw new ApiError("upstream_error", "Could not stop the token. Try again in a moment.");
  if (!rows[0]) return false;
  await logEvent("token_revoked", req);
  return true;
}

/** The server's own session of the owner, which a caller with an API token acts through. */
let server: Held | null = null;
let serverQueue: Promise<unknown> = Promise.resolve();

async function serverSession(config: ReadyConfig): Promise<Held> {
  if (fresh(server ?? undefined)) return server as Held;
  const run = serverQueue.then(async () => {
    if (fresh(server ?? undefined)) return server as Held;
    if (server) {
      const { data } = await statelessClient(config).auth.refreshSession({
        refresh_token: server.refreshToken,
      });
      if (data.session) return (server = toHeld(data.session));
    }
    return (server = await ownerSignIn(config));
  });
  serverQueue = run.catch(() => null);
  return run;
}

/** That session, for what the server listens to and looks at by itself. */
export async function serverAccess(): Promise<Access> {
  const config = requireConfig();
  const { accessToken: token, expiresAt } = await serverSession(config);
  return { url: config.supabaseUrl, anonKey: config.supabaseAnonKey, token, expiresAt };
}
export async function serverClient(): Promise<Db> {
  const config = requireConfig();
  return tokenClient((await serverSession(config)).accessToken, config);
}

// ── who is calling ─────────────────────────────────────────────────────────
export interface Caller {
  /** Acts as the owner; row level security applies. */
  supabase: Db;
  token: string;
  userId: string;
  sessionId: string | null;
  via: "session" | "api-token";
  /** The API token's id, where it is one. */
  tokenId?: string;
}

/** How long such a look-up may take: others stand behind it. */
const LOOK_MS = 3_000;

/** Throws for a token that was stopped since its request began. */
async function tokenStands(id: string): Promise<void> {
  const rows = rowsOf(
    await adminClient()
      .from("fd_api_tokens")
      .select("id")
      .eq("id", id)
      .is("revoked_at", null)
      .abortSignal(AbortSignal.timeout(LOOK_MS)),
  );
  if (!rows || (rows[0] && rows[0].id !== id)) throw tokensAway();
  if (!rows[0]) throw new ApiError("unauthorized", "That API token was revoked.");
}

/** How many requests a minute one address may make with a token that is not accepted. */
const BAD_TOKEN_PER_MINUTE = 30;

/**
 * Who sent this request: the owner's own session, or an API token. Only the owner of this
 * instance is accepted, since the Supabase project may have other users. A session is asked
 * about at the auth server, so one that was ended stops working at once.
 *
 * `proof` is asked of a token once it is known, and before anything is done with it.
 */
export async function authenticate(
  req: NextRequest,
  proof?: (token: string) => Promise<void>,
): Promise<Caller> {
  const config = requireConfig();
  const header = req.headers.get("authorization");
  const bearer = header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : null;
  if (!bearer)
    throw new ApiError(
      "unauthorized",
      "Send an API token or a session as `Authorization: Bearer`.",
    );
  const refuse = (message: string): never => {
    limit(req, "bad-token", BAD_TOKEN_PER_MINUTE);
    throw new ApiError("unauthorized", message);
  };

  if (bearer.startsWith(TOKEN_PREFIX)) {
    const admin = adminClient(config);
    const rows = rowsOf<{ id: string; last_used_at: string | null }>(
      await admin
        .from("fd_api_tokens")
        .select("id, last_used_at")
        .eq("token_hash", sha256(bearer))
        .eq("user_id", config.ownerUserId)
        .is("revoked_at", null),
    );
    // Not a 401: that tells an app that its token is dead, and only the database can say so.
    if (!rows) throw tokensAway();
    const [data] = rows;
    if (!data) return refuse("That API token is not known, or was revoked.");
    const last = data.last_used_at ? Date.parse(data.last_used_at as string) : 0;
    if (Date.now() - last > 60_000)
      await admin
        .from("fd_api_tokens")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", data.id);
    await proof?.(data.id as string);
    // Read anew: all of that may have taken a while.
    const now = requireConfig();
    const session = await serverSession(now);
    return {
      supabase: tokenClient(session.accessToken, now),
      token: session.accessToken,
      userId: now.ownerUserId,
      sessionId: null,
      via: "api-token",
      tokenId: data.id as string,
    };
  }

  const claims = decodeJwt(bearer);
  if (claims?.sub !== config.ownerUserId) return refuse(SESSION_EXPIRED);
  const { data, error } = await statelessClient(config).auth.getUser(bearer);
  // Only the auth server's own word ends a session: one that is away, or busy, has said nothing.
  if (error && !isAuthSessionMissingError(error) && ![401, 403].includes(error.status ?? 0))
    throw tokensAway();
  if (!error && !data.user.id) throw tokensAway();
  if (error || data.user.id !== config.ownerUserId) return refuse(SESSION_EXPIRED);
  return {
    supabase: tokenClient(bearer, config),
    token: bearer,
    userId: config.ownerUserId,
    sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
    via: "session",
  };
}

/**
 * How long the body of such a request may take. It is a name and a passcode. (Next has all of it before a
 * route begins, for as long as the proxy looks at `/api`; until then nothing was looked up.)
 */
const BODY_MS = 10_000;

export interface Proven {
  caller: Caller;
  /** What was sent, without the proof. */
  body: <S extends z.ZodType>(schema: S) => Promise<z.infer<S>>;
  /** With a token: the hash its passcode was held against, and whether it is there still. */
  hash?: string;
  stands?: Stands;
}

/**
 * Who asks for what an API token alone may not do: the owner's session, or a token that has the passcode
 * in the body of this very request. Nothing is kept of it, so the next request needs it again; and it is
 * out of the body before anything else reads that, so no error can say it.
 *
 * A token can be stopped while its request is on the way, and a body can be sent as slowly as somebody
 * likes. So it is looked up again when all of that has come, right before the passcode is tried, once more
 * before the try is counted, and last of all before the route begins.
 */
export async function proven(req: NextRequest): Promise<Proven> {
  let rest: unknown;
  let hash: string | undefined;
  let stands: Stands | undefined;
  const caller = await authenticate(req, async (token) => {
    const still = (stands = () => tokenStands(token));
    // One that was stopped is told so before it hears what is wrong with what it sent.
    const sent = await unchecked(req, MAX_BODY_BYTES, BODY_MS).then(
      (body) => ({ body }),
      (wrong: unknown) => ({ wrong }),
    );
    await still();
    if ("wrong" in sent) throw sent.wrong;
    const { proof, ...others } = (sent.body ?? {}) as Record<string, unknown>;
    rest = others;
    hash = await checkProof(req, proof, still);
  });
  await stands?.();
  return {
    caller,
    hash,
    stands,
    body: async (schema) => (caller.via === "api-token" ? schema.parse(rest) : body(req, schema)),
  };
}

/**
 * Setup's routes are open until setup is finished; after that they are the owner's own session's.
 * `tokens`: an API token's too, for what brings the tables up to date. Never for what says where the
 * journal is, or has the server look at an address: a found token would move the journal with it.
 */
export async function guardSetup(req: NextRequest, { tokens = false } = {}): Promise<void> {
  limit(req, "setup", 40);
  let finished: boolean;
  try {
    finished = getConfig().setupCompletedAt !== null;
  } catch {
    // A configuration that cannot be read has nothing in it to protect.
    return;
  }
  if (finished) await (tokens ? authenticate(req) : authenticateOwner(req));
}
