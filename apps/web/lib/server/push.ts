// Web push for the day's nudge (spec 13). A push carries no words at all: the notification's
// text is in the service worker, so nothing but "wake up" passes through the push service,
// and no payload has to be encrypted. What identifies this server to the push service is a
// VAPID key pair (RFC 8292), made once and kept in /data.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { type NudgeSettings, nudgeDue } from "@feed/shared/nudge";
import { dataPath } from "./paths";

export interface VapidKeys {
  /** The public key as browsers want it: the uncompressed P-256 point, base64url. */
  publicKey: string;
  /** The private key as a JWK's `d`. */
  privateKey: string;
}
const b64 = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString("base64url");

export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const point = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(jwk.x, "base64url"),
    Buffer.from(jwk.y, "base64url"),
  ]);
  return {
    publicKey: b64(point),
    privateKey: (privateKey.export({ format: "jwk" }) as { d: string }).d,
  };
}

/** This server's keys: made the first time they are wanted, and kept at /data/vapid.json. */
export function vapidKeys(): VapidKeys {
  const file = dataPath("vapid.json");
  if (existsSync(file)) {
    try {
      const kept = JSON.parse(readFileSync(file, "utf8")) as Partial<VapidKeys>;
      if (kept.publicKey && kept.privateKey)
        return { publicKey: kept.publicKey, privateKey: kept.privateKey };
    } catch {
      // A file that cannot be read is replaced: devices subscribe again with the new key.
    }
  }
  const keys = generateVapidKeys();
  writeFileSync(file, `${JSON.stringify(keys)}\n`, { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // best effort on filesystems without POSIX modes
  }
  return keys;
}

/**
 * Who a push service may write to about this server's pushes (the `sub` of RFC 8292): the
 * address the owner switched nudges on at, which is kept then, unless FEED_PUSH_CONTACT
 * names another.
 */
export function pushContact(): string {
  try {
    const kept = JSON.parse(readFileSync(dataPath("push-contact.json"), "utf8")) as {
      origin?: string;
    };
    if (kept.origin) return kept.origin;
  } catch {
    // Not kept yet.
  }
  return "https://feed.invalid";
}
export function keepPushContact(origin: string): void {
  if (!/^https:\/\//.test(origin) || pushContact() === origin) return;
  writeFileSync(dataPath("push-contact.json"), `${JSON.stringify({ origin })}\n`);
}

/** The `Authorization` header that tells a push service who is sending (RFC 8292). */
export function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  contact: string,
  now: number,
): string {
  const point = Buffer.from(keys.publicKey, "base64url");
  const key = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey,
      x: b64(point.subarray(1, 33)),
      y: b64(point.subarray(33, 65)),
    },
  });
  const part = (value: unknown) => b64(Buffer.from(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: contact,
  })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${b64(signature)}, k=${keys.publicKey}`;
}

/** Checks a token as a push service would: for tests, and for nothing else. */
export function vapidPublicKey(keys: VapidKeys) {
  const point = Buffer.from(keys.publicKey, "base64url");
  return createPublicKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", x: b64(point.subarray(1, 33)), y: b64(point.subarray(33, 65)) },
  });
}

export interface PushNet {
  fetch(
    url: string,
    init: { method: string; headers: Record<string, string> },
  ): Promise<{ status: number }>;
  now(): number;
}
export interface NudgeDb {
  /** The owner's settings, or nothing when there are none yet. */
  settings(): Promise<NudgeSettings | null>;
  subscriptions(): Promise<{ id: string; endpoint: string }[]>;
  /** A subscription the push service says is gone. */
  forget(id: string): Promise<void>;
}
export interface NudgeState {
  /** The date (where the owner is) of the last nudge sent. */
  sentOn(): string | null;
  sent(date: string): void;
}

/**
 * The nudge (spec 13): at most one a day, at its moment in the owner's window, to every
 * device that asked for it, and nothing when nudges are off. Says what it did.
 */
export async function nudge(
  db: NudgeDb,
  net: PushNet,
  state: NudgeState,
  options: { keys: VapidKeys; contact: string; seed: string },
): Promise<{ sent: number; gone: number; date: string } | null> {
  const settings = await db.settings();
  if (!settings?.nudges) return null;
  const { due, date } = nudgeDue(settings, net.now(), state.sentOn(), options.seed);
  if (!due) return null;
  // Marked before sending: a push service that hangs must not make it two.
  state.sent(date);
  let [sent, gone] = [0, 0];
  for (const subscription of await db.subscriptions()) {
    try {
      const answer = await net.fetch(subscription.endpoint, {
        method: "POST",
        headers: {
          Authorization: vapidAuthorization(
            subscription.endpoint,
            options.keys,
            options.contact,
            net.now(),
          ),
          // Worth delivering for the rest of the day, and no longer.
          TTL: "43200",
          Urgency: "normal",
          "Content-Length": "0",
        },
      });
      if (answer.status === 404 || answer.status === 410) {
        await db.forget(subscription.id);
        gone++;
      } else if (answer.status >= 200 && answer.status < 300) sent++;
    } catch {
      // A push service that cannot be reached: this device goes without today's.
    }
  }
  return { sent, gone, date };
}
