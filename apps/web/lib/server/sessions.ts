// The browsers' sessions, kept by the server (spec 05). The auth server gives a new refresh token
// for every one that is spent, and ends the whole session when it is shown one that is two or more
// behind. A browser cannot be trusted to have the newest: an answer is lost whenever a phone puts
// the app away or the signal goes. So the browser holds a key that never changes, and the newest
// token stays here, on the disk before it is needed again.
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { decryptJson, encryptJson, type Envelope } from "./crypto";
import { sha256 } from "./passcode";
import { dataPath } from "./paths";
import { appSecret } from "./secret";

interface Kept {
  refreshToken: string;
  sessionId: string | null;
  /** Epoch milliseconds: when the token was last replaced. */
  at: number;
}
/** By the SHA-256 of the browser's key: what is on the disk opens nothing by itself. */
type Sessions = Record<string, Kept>;

const FILE = "sessions.json";
/** As long as the browser keeps its cookie. */
export const KEPT_FOR_S = 60 * 60 * 24 * 400;

let cache: { mtimeMs: number; size: number; sessions: Sessions } | null = null;
/** What could not be written still holds until the server stops. */
let unwritten: Sessions | null = null;

function read(): Sessions {
  if (unwritten) return unwritten;
  const file = dataPath(FILE);
  if (!existsSync(file)) return {};
  const { mtimeMs, size } = statSync(file);
  if (cache?.mtimeMs === mtimeMs && cache.size === size) return cache.sessions;
  try {
    const envelope = JSON.parse(readFileSync(file, "utf8")) as Envelope;
    const sessions = decryptJson<Sessions>(envelope, appSecret().value);
    cache = { mtimeMs, size, sessions };
    return sessions;
  } catch (err) {
    // Every browser signs in again, which is all that is lost with it.
    console.error("[auth] the sessions could not be read", err);
    return {};
  }
}

function write(sessions: Sessions): void {
  const oldest = Date.now() - KEPT_FOR_S * 1000;
  const kept = Object.fromEntries(Object.entries(sessions).filter(([, { at }]) => at > oldest));
  const file = dataPath(FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(encryptJson(kept, appSecret().value)), { mode: 0o600 });
    renameSync(tmp, file);
    unwritten = null;
  } catch (err) {
    console.error("[auth] the sessions could not be written", err);
    unwritten = kept;
  }
  cache = null;
}

/** The newest refresh token of the browser with this key. */
export const tokenOf = (key: string): string | undefined => read()[sha256(key)]?.refreshToken;

export function keep(key: string, refreshToken: string, sessionId: string | null): void {
  write({ ...read(), [sha256(key)]: { refreshToken, sessionId, at: Date.now() } });
}

/** Forgets one browser, by its key or by the session it had. */
export function forget(which: { key: string } | { sessionId: string }): void {
  const sessions = read();
  const left = Object.entries(sessions).filter(([hash, { sessionId }]) =>
    "key" in which ? hash !== sha256(which.key) : sessionId !== which.sessionId,
  );
  if (left.length < Object.keys(sessions).length) write(Object.fromEntries(left));
}

export const forgetAll = (): void => write({});
