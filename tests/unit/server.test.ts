// The server's own rules (spec 02, 05): the encrypted configuration, what the environment
// overrides, the lockout's arithmetic, the passcode, the limiter.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyPasscodeReset,
  emptyConfig,
  getConfig,
  normalizePublicUrl,
  readStoredConfig,
  stageOf,
  updateStoredConfig,
} from "@web/lib/server/config.ts";
import { decryptJson, DecryptError, encryptJson } from "@web/lib/server/crypto.ts";
import {
  BASE_LOCK_MS,
  clearLockout,
  DECAY_MS,
  lockDurationMs,
  MAX_LOCK_MS,
  nextOnFailure,
  readLockout,
  recordFailure,
  remainingLockMs,
} from "@web/lib/server/lockout.ts";
import {
  hashPasscode,
  isValidPasscode,
  safeEqual,
  sha256,
  shapeOf,
  verifyPasscode,
} from "@web/lib/server/passcode.ts";
import { dataPath, resetDataDirCache } from "@web/lib/server/paths.ts";
import { rateLimit, resetRateLimits } from "@web/lib/server/rate-limit.ts";
import { appSecret } from "@web/lib/server/secret.ts";
import { normalizeSupabaseUrl } from "@web/lib/server/url.ts";

const dir = mkdtempSync(path.join(tmpdir(), "feed-data-"));
const ENV = [
  "APP_SECRET",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL",
  "PUBLIC_APP_URL",
  "RESET_PASSCODE",
];

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const name of ENV) vi.stubEnv(name, "");
  vi.stubEnv("FEED_DATA_DIR", dir);
  resetDataDirCache();
  resetRateLimits();
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const connected = {
  supabaseUrl: "https://db.example.com",
  supabaseAnonKey: "anon",
  supabaseServiceRoleKey: "service",
};
const complete = {
  ...connected,
  schemaVerified: true,
  ownerUserId: "0190a0c0-0000-7000-8000-000000000000",
  ownerPassword: "p",
  passcodeHash: "h",
};

describe("the saved configuration", () => {
  it("is encrypted with the app's secret and unreadable with another", () => {
    const envelope = encryptJson({ passcode: "never in the clear" }, "one secret of some length");
    expect(JSON.stringify(envelope)).not.toContain("never in the clear");
    expect(decryptJson(envelope, "one secret of some length")).toEqual({
      passcode: "never in the clear",
    });
    expect(() => decryptJson(envelope, "another secret entirely")).toThrow(DecryptError);
    expect(() =>
      decryptJson(
        {
          ...envelope,
          data:
            envelope.data.replace(/^./, "A") === envelope.data
              ? `B${envelope.data.slice(1)}`
              : envelope.data.replace(/^./, "A"),
        },
        "one secret of some length",
      ),
    ).toThrow(DecryptError);
  });

  it("is written to the data directory, and nothing in the file is in the clear", () => {
    expect(readStoredConfig()).toBeNull();
    updateStoredConfig({
      ...connected,
      databaseUrl: "postgres://postgres:secret@db.example.com/postgres",
    });
    const text = readFileSync(dataPath("config.json"), "utf8");
    for (const secret of ["db.example.com", "anon", "service", "secret"])
      expect(text).not.toContain(secret);
    expect(readStoredConfig()).toMatchObject(connected);
    // The secret was made on first use and is kept beside it.
    expect(appSecret().source).toBe("file");
    expect(readFileSync(dataPath("secret"), "utf8").trim().length).toBeGreaterThanOrEqual(32);
  });

  it("cannot be read after APP_SECRET changes", () => {
    vi.stubEnv("APP_SECRET", "the first secret, long enough");
    updateStoredConfig(connected);
    expect(getConfig().supabaseUrl).toBe("https://db.example.com");
    vi.stubEnv("APP_SECRET", "a second secret, long enough");
    // Another file time, so that the copy in memory is not what is read.
    writeFileSync(dataPath("config.json"), `${readFileSync(dataPath("config.json"), "utf8")} `);
    expect(() => getConfig()).toThrow(DecryptError);
    vi.stubEnv("APP_SECRET", "short");
    expect(() => appSecret()).toThrow(/at least 16/);
  });

  it("gives way to the environment, value by value", () => {
    updateStoredConfig(connected);
    vi.stubEnv("SUPABASE_URL", "https://other.example.com/");
    vi.stubEnv("PUBLIC_APP_URL", "feed.example.com/");
    const config = getConfig();
    expect(config.supabaseUrl).toBe("https://other.example.com");
    expect(config.supabaseAnonKey).toBe("anon");
    expect(config.fromEnv).toEqual({
      supabaseUrl: true,
      anonKey: false,
      serviceRoleKey: false,
      databaseUrl: false,
    });
    expect(config.publicAppUrl).toBe("https://feed.example.com");
    expect(normalizePublicUrl("javascript:alert(1)")).toBeNull();
    expect(normalizePublicUrl("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("knows how far setup has come", () => {
    expect(stageOf(emptyConfig())).toBe("connect");
    expect(stageOf({ ...emptyConfig(), ...connected })).toBe("database");
    expect(stageOf({ ...emptyConfig(), ...connected, schemaVerified: true })).toBe("passcode");
    expect(stageOf({ ...emptyConfig(), ...complete })).toBe("complete");
  });

  it("RESET_PASSCODE clears the passcode and nothing else", () => {
    updateStoredConfig({
      ...complete,
      passcodeShape: { kind: "digits", length: 6 },
      setupCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(applyPasscodeReset()).toBe(false);
    for (const value of ["true", "1", "YES"]) {
      updateStoredConfig({ passcodeHash: "h" });
      vi.stubEnv("RESET_PASSCODE", value);
      expect(applyPasscodeReset(), value).toBe(true);
    }
    const after = getConfig();
    expect(after).toMatchObject({
      ...connected,
      passcodeHash: null,
      passcodeShape: null,
      stage: "passcode",
      setupCompletedAt: "2026-01-01T00:00:00.000Z",
      ownerUserId: complete.ownerUserId,
    });
    // With nothing left to clear it does nothing, however often the server starts.
    expect(applyPasscodeReset()).toBe(false);
  });
});

describe("the lockout", () => {
  it("allows four mistakes, locks for 30 seconds on the fifth, then doubles up to an hour", () => {
    expect([1, 4, 5, 6, 7, 11, 12, 40].map(lockDurationMs)).toEqual([
      0,
      0,
      30_000,
      60_000,
      120_000,
      1_920_000,
      MAX_LOCK_MS,
      MAX_LOCK_MS,
    ]);
    expect(BASE_LOCK_MS).toBe(30_000);
    expect(MAX_LOCK_MS).toBe(3_600_000);
  });

  it("counts on from where it was, and forgets after a quiet day", () => {
    let state = { failures: 0, lockedUntil: 0, lastFailureAt: 0 };
    for (let i = 0; i < 5; i++) state = nextOnFailure(state, 1_000_000 + i);
    expect(state).toEqual({
      failures: 5,
      lockedUntil: 1_000_004 + 30_000,
      lastFailureAt: 1_000_004,
    });
    expect(remainingLockMs(state, 1_000_004 + 10_000)).toBe(20_000);
    expect(remainingLockMs(state, 1_000_004 + 40_000)).toBe(0);
    expect(nextOnFailure(state, 1_100_000).lockedUntil).toBe(1_100_000 + 60_000);
    expect(nextOnFailure(state, 1_000_004 + DECAY_MS + 1)).toMatchObject({
      failures: 1,
      lockedUntil: 0,
    });
  });

  it("is kept in a file, so a restart does not unlock; a file that cannot be read locks", () => {
    expect(readLockout().failures).toBe(0);
    for (let i = 0; i < 5; i++) recordFailure(2_000_000);
    expect(JSON.parse(readFileSync(dataPath("lockout.json"), "utf8"))).toEqual({
      failures: 5,
      lockedUntil: 2_030_000,
      lastFailureAt: 2_000_000,
    });
    expect(remainingLockMs(readLockout(), 2_000_001)).toBe(29_999);
    clearLockout();
    expect(readLockout().failures).toBe(0);
    writeFileSync(dataPath("lockout.json"), "{ not json");
    expect(remainingLockMs(readLockout(), Date.now())).toBeGreaterThan(0);
  });
});

describe("the passcode", () => {
  it("is six or more digits, or a phrase", () => {
    expect(
      ["314159", "12345678901234", "paper boats", "correct horse battery staple"].every(
        isValidPasscode,
      ),
    ).toBe(true);
    expect(["", "12345", "short", "x".repeat(129)].some(isValidPasscode)).toBe(false);
    expect(shapeOf("314159")).toEqual({ kind: "digits", length: 6 });
    expect(shapeOf("31415926")).toEqual({ kind: "digits", length: 8 });
    // Only its kind is kept for a phrase, and for digits too many for a row of dots.
    expect(shapeOf("paper boats")).toEqual({ kind: "phrase", length: null });
    expect(shapeOf("1234567890123")).toEqual({ kind: "phrase", length: null });
  });

  it("is kept as an argon2id hash that only the passcode matches", async () => {
    const hash = await hashPasscode("314159");
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(hash).not.toBe(await hashPasscode("314159"));
    expect(await verifyPasscode(hash, "314159")).toBe(true);
    expect(await verifyPasscode(hash, "314158")).toBe(false);
    expect(await verifyPasscode("not a hash", "314159")).toBe(false);
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd") || safeEqual("abc", "abcd")).toBe(false);
    expect(sha256("fd_token")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the limiter", () => {
  it("lets a caller through so many times in a window, and says how long to wait", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("a", 3, 60_000, 1000 + i).allowed).toBe(true);
    expect(rateLimit("a", 3, 60_000, 2000)).toEqual({ allowed: false, retryAfterSeconds: 59 });
    // Another caller is not counted with the first, and the window moves on.
    expect(rateLimit("b", 3, 60_000, 2000).allowed).toBe(true);
    expect(rateLimit("a", 3, 60_000, 61_001).allowed).toBe(true);
  });
});

describe("a Supabase address", () => {
  it("is cut down to its base, whatever was pasted", () => {
    expect(normalizeSupabaseUrl("https://db.example.com/")).toBe("https://db.example.com");
    expect(normalizeSupabaseUrl(" https://db.example.com/rest/v1/ ")).toBe(
      "https://db.example.com",
    );
    expect(normalizeSupabaseUrl("db.example.com/auth/v1")).toBe("https://db.example.com");
    expect(normalizeSupabaseUrl("http://127.0.0.1:24421")).toBe("http://127.0.0.1:24421");
    expect(normalizeSupabaseUrl("ftp://db.example.com")).toBeNull();
    expect(normalizeSupabaseUrl("not an address")).toBeNull();
  });
});
