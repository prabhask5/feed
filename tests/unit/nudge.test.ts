// The day's nudge (spec 13): at most one a day, inside the owner's window, never a word of a
// thought, and nothing at all when it is off. The clock and the push service are fakes.
import { verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NUDGE_TEXT, nudgeDue, nudgeMinute, type NudgeSettings } from "@feed/shared/nudge";
import {
  generateVapidKeys,
  nudge,
  type NudgeDb,
  vapidAuthorization,
  vapidPublicKey,
} from "@web/lib/server/push.ts";

const ON: NudgeSettings = {
  nudges: true,
  nudge_from: 9,
  nudge_to: 21,
  nudge_days: [0, 1, 2, 3, 4, 5, 6],
  nudge_tz: "Europe/Lisbon",
};
const at = (iso: string) => Date.parse(iso);

describe("when a nudge is due", () => {
  it("has its minute inside the window, the same each time it is asked, and another on another day", () => {
    const minutes = new Set<number>();
    for (let day = 1; day <= 28; day++) {
      const date = `2026-02-${String(day).padStart(2, "0")}`;
      const minute = nudgeMinute(date, 9, 21, "seed");
      expect(minute).toBe(nudgeMinute(date, 9, 21, "seed"));
      expect(minute).toBeGreaterThanOrEqual(9 * 60);
      expect(minute).toBeLessThan(21 * 60);
      minutes.add(minute);
    }
    expect(minutes.size).toBeGreaterThan(20);
    expect(nudgeMinute("2026-02-01", 9, 21, "another seed")).not.toBe(
      nudgeMinute("2026-02-01", 9, 21, "seed"),
    );
    // A window of one hour is that hour.
    expect(Math.floor(nudgeMinute("2026-02-01", 7, 8, "seed") / 60)).toBe(7);
  });

  it("is due from its minute to the end of the window, once, on the clock where the owner is", () => {
    // In winter Lisbon is on UTC.
    const minute = nudgeMinute("2026-02-03", 9, 21, "seed");
    const moment = (m: number) => at("2026-02-03T00:00:00Z") + m * 60_000;
    expect(nudgeDue(ON, moment(minute - 1), null, "seed")).toEqual({
      due: false,
      date: "2026-02-03",
    });
    expect(nudgeDue(ON, moment(minute), null, "seed")).toEqual({ due: true, date: "2026-02-03" });
    expect(nudgeDue(ON, moment(21 * 60 - 1), "2026-02-02", "seed").due).toBe(true);
    // Sent already today; the window closed (a server that was away sends nothing late); off.
    expect(nudgeDue(ON, moment(minute + 5), "2026-02-03", "seed").due).toBe(false);
    expect(nudgeDue(ON, moment(21 * 60), null, "seed").due).toBe(false);
    expect(nudgeDue({ ...ON, nudges: false }, moment(minute), null, "seed").due).toBe(false);
    // In Tokyo the same moment is another hour, and at night another day.
    const tokyo = { ...ON, nudge_tz: "Asia/Tokyo" };
    expect(nudgeDue(tokyo, at("2026-02-03T16:00:00Z"), null, "seed")).toEqual({
      due: false,
      date: "2026-02-04",
    });
  });

  it("comes only on the days chosen", () => {
    // 2026-02-03 is a Tuesday: day 1.
    const late = at("2026-02-03T20:59:00Z");
    expect(nudgeDue({ ...ON, nudge_days: [1] }, late, null, "seed").due).toBe(true);
    expect(nudgeDue({ ...ON, nudge_days: [0, 2, 3, 4, 5, 6] }, late, null, "seed").due).toBe(false);
    expect(nudgeDue({ ...ON, nudge_days: [] }, late, null, "seed").due).toBe(false);
  });
});

describe("the nudge job", () => {
  const keys = generateVapidKeys();
  function world(
    settings: NudgeSettings | null,
    subscriptions = [{ id: "a", endpoint: "https://push.example.com/send/abc" }],
  ) {
    const posts: { url: string; headers: Record<string, string>; body?: unknown }[] = [];
    const w = {
      now: at("2026-02-03T20:59:00Z"),
      status: 201 as number | "down",
      sentOn: null as string | null,
      forgotten: [] as string[],
      posts,
    };
    const db: NudgeDb = {
      settings: async () => settings,
      subscriptions: async () => subscriptions.filter((s) => !w.forgotten.includes(s.id)),
      forget: async (id) => void w.forgotten.push(id),
    };
    const run = () =>
      nudge(
        db,
        {
          now: () => w.now,
          fetch: async (url, init) => {
            posts.push({ url, headers: init.headers, body: (init as { body?: unknown }).body });
            if (w.status === "down") throw new Error("unreachable");
            return { status: w.status };
          },
        },
        { sentOn: () => w.sentOn, sent: (date) => void (w.sentOn = date) },
        { keys, contact: "https://feed.example.com", seed: "seed" },
      );
    return { w, run };
  }

  it("sends one push a day inside the window, with no words in it, to every device", async () => {
    const { w, run } = world(ON, [
      { id: "a", endpoint: "https://push.example.com/send/abc" },
      { id: "b", endpoint: "https://updates.push.example.org/wpush/v2/xyz" },
    ]);
    expect(await run()).toEqual({ sent: 2, gone: 0, date: "2026-02-03" });
    expect(w.posts.map((post) => post.url)).toEqual([
      "https://push.example.com/send/abc",
      "https://updates.push.example.org/wpush/v2/xyz",
    ]);
    for (const post of w.posts) {
      // Nothing is carried: no body, so no thought, and not even the nudge's own words.
      expect(post.body).toBeUndefined();
      expect(post.headers["Content-Length"]).toBe("0");
      expect(post.headers.TTL).toBe("43200");
      expect(JSON.stringify(post)).not.toContain(NUDGE_TEXT);
    }
    // Asked again the same day, a minute later and at night: nothing more.
    w.now += 60_000;
    expect(await run()).toBeNull();
    w.now = at("2026-02-03T23:30:00Z");
    expect(await run()).toBeNull();
    expect(w.posts).toHaveLength(2);
    // The next day, before its moment nothing; at the end of its window, one each again.
    w.now = at("2026-02-04T08:59:00Z");
    expect(await run()).toBeNull();
    w.now = at("2026-02-04T20:59:00Z");
    expect(await run()).toMatchObject({ sent: 2, date: "2026-02-04" });
    expect(w.posts).toHaveLength(4);
  });

  it("sends nothing when nudges are off, when there are no settings, or outside the window", async () => {
    for (const settings of [{ ...ON, nudges: false }, null]) {
      const { w, run } = world(settings);
      expect(await run()).toBeNull();
      expect(w.posts).toEqual([]);
      expect(w.sentOn).toBeNull();
    }
    const { w, run } = world(ON);
    w.now = at("2026-02-03T21:00:00Z");
    expect(await run()).toBeNull();
    w.now = at("2026-02-03T08:59:00Z");
    expect(await run()).toBeNull();
    expect(w.posts).toEqual([]);
  });

  it("forgets a device the push service says is gone, and is not made two by a service that is down", async () => {
    const gone = world(ON);
    gone.w.status = 410;
    expect(await gone.run()).toEqual({ sent: 0, gone: 1, date: "2026-02-03" });
    expect(gone.w.forgotten).toEqual(["a"]);
    const down = world(ON);
    down.w.status = "down";
    expect(await down.run()).toEqual({ sent: 0, gone: 0, date: "2026-02-03" });
    down.w.status = 201;
    expect(await down.run()).toBeNull();
    expect(down.w.posts).toHaveLength(1);
  });

  it("says who is sending in the way push services check (RFC 8292)", () => {
    const now = at("2026-02-03T12:00:00Z");
    const header = vapidAuthorization(
      "https://push.example.com/send/abc?x=1",
      keys,
      "https://feed.example.com",
      now,
    );
    const found = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
    expect(found).not.toBeNull();
    const [, head, claims, signature, k] = found as unknown as string[];
    expect(k).toBe(keys.publicKey);
    // The public key is the uncompressed point: 65 bytes, the first of them 4.
    expect([...Buffer.from(k!, "base64url")].length).toBe(65);
    expect(Buffer.from(k!, "base64url")[0]).toBe(4);
    expect(JSON.parse(Buffer.from(head!, "base64url").toString())).toEqual({
      typ: "JWT",
      alg: "ES256",
    });
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toEqual({
      aud: "https://push.example.com",
      exp: now / 1000 + 12 * 3600,
      sub: "https://feed.example.com",
    });
    expect(Buffer.from(signature!, "base64url")).toHaveLength(64);
    expect(
      verify(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: vapidPublicKey(keys), dsaEncoding: "ieee-p1363" },
        Buffer.from(signature!, "base64url"),
      ),
    ).toBe(true);
  });
});
