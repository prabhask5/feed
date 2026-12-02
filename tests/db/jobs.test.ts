// The outside jobs against the real database (spec 10): the rows they read and write through
// the service role, with the outside world played by the test. What they send is in
// tests/unit/outside.test.ts.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nudgeDb, outsideDb } from "@web/lib/server/jobs.ts";
import { generateVapidKeys, nudge } from "@web/lib/server/push.ts";
import { adminClient } from "@web/lib/server/supabase.ts";
import {
  fillWeather,
  forgetGeocoderAnswers,
  type Net,
  refinePlaces,
} from "@web/lib/server/outside.ts";
import { stack } from "../support/journal.ts";
import { asUser, available, createUser, dropUser, open } from "./support/helpers.ts";

describe.skipIf(!available)("the outside jobs and the database", () => {
  let db: pg.Client;
  let owner: string;
  const { url, serviceRoleKey } = stack();
  const outside = outsideDb(
    adminClient({ supabaseUrl: url, supabaseServiceRoleKey: serviceRoleKey }),
  );
  const asked: string[] = [];
  const net: Net = {
    fetch: async (input) => {
      const address = new URL(String(input));
      asked.push(address.pathname);
      const body = address.pathname.endsWith("/reverse")
        ? { address: { neighbourhood: "Williamsburg", city: "New York" } }
        : {
            hourly: {
              weather_code: Array(24).fill(71),
              temperature_2m: Array(24).fill(-2.04),
              wind_speed_10m: Array(24).fill(3),
            },
          };
      return new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
      });
    },
    wait: async () => {},
    now: () => Date.parse("2026-05-10T12:00:00Z"),
  };
  const refine = () =>
    refinePlaces(outside, net, { url: "http://geocoder.example.com", userAgent: "Feed/test" });
  const weather = () =>
    fillWeather(outside, net, {
      forecastUrl: "http://weather.example.com/forecast",
      archiveUrl: "http://weather.example.com/archive",
    });

  beforeAll(async () => {
    db = await open();
    await db.query("truncate fd_thoughts, fd_places, fd_settings cascade");
    owner = await createUser(db);
    forgetGeocoderAnswers();
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await db.end();
  });

  it("do nothing until switched on; then name places the device named, and give thoughts their weather, once", async () => {
    const [here, home, thought, placeless] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    await asUser(db, owner, async (q) => {
      await q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([
          {
            op_id: randomUUID(),
            kind: "place.create",
            place: { id: here, name: "Bushwick, New York", lat: 40.7142, lng: -73.9614 },
          },
          {
            op_id: randomUUID(),
            kind: "place.create",
            place: { id: home, name: "Bushwick, New York", lat: 40.6782, lng: -73.9442 },
          },
          { op_id: randomUUID(), kind: "place.rename", id: home, name: "Home" },
          {
            op_id: randomUUID(),
            kind: "thought.create",
            thought: {
              id: thought,
              body: "Snow on the bridge.",
              written_at: "2026-01-15T08:20:00Z",
              tz: "America/New_York",
              lat: 40.7142,
              lng: -73.9614,
              place_id: here,
            },
          },
          {
            op_id: randomUUID(),
            kind: "thought.create",
            thought: {
              id: placeless,
              body: "Nowhere.",
              written_at: "2026-01-15T09:00:00Z",
              tz: "UTC",
            },
          },
        ]),
      ]);
    });
    const state = async () => ({
      places: (
        await db.query(
          "select name, source from fd_places where id = any($1::uuid[]) order by name",
          [[here, home]],
        )
      ).rows,
      thoughts: (
        await db.query(
          "select body, weather, revision, seq from fd_thoughts where id = any($1::uuid[]) order by body",
          [[thought, placeless]],
        )
      ).rows,
    });
    const before = await state();

    // Off (no settings row at all, then a row with both off): nobody is asked, nothing changes.
    expect([await refine(), await weather()]).toEqual([
      { asked: 0, refined: 0 },
      { asked: 0, filled: 0 },
    ]);
    await asUser(db, owner, (q) =>
      q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([{ op_id: randomUUID(), kind: "settings.set", changes: { place: true } }]),
      ]),
    );
    expect([await refine(), await weather()]).toEqual([
      { asked: 0, refined: 0 },
      { asked: 0, filled: 0 },
    ]);
    expect(asked).toEqual([]);
    expect(await state()).toEqual(before);

    await asUser(db, owner, (q) =>
      q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([
          {
            op_id: randomUUID(),
            kind: "settings.set",
            changes: { place_refine: true, weather: true },
          },
        ]),
      ]),
    );
    expect(await refine()).toEqual({ asked: 1, refined: 1 });
    expect(await weather()).toEqual({ asked: 1, filled: 1 });
    const after = await state();
    // The device's name is refined; the owner's own word for a place is not touched.
    expect(after.places).toEqual([
      { name: "Home", source: "owner" },
      { name: "Williamsburg, New York", source: "server" },
    ]);
    // The weather is on the thought, which is not thereby edited, and devices will pull it.
    expect(after.thoughts[0]).toMatchObject({ body: "Nowhere.", weather: null });
    expect(after.thoughts[1]).toMatchObject({
      body: "Snow on the bridge.",
      weather: { kind: "snow", temp_c: -2 },
      revision: 1,
    });
    expect(Number(after.thoughts[1].seq)).toBeGreaterThan(Number(before.thoughts[1].seq));
    expect(asked).toEqual(["/reverse", "/archive"]);

    // Again: nothing left to ask.
    expect([await refine(), await weather()]).toEqual([
      { asked: 0, refined: 0 },
      { asked: 0, filled: 0 },
    ]);
    expect(asked).toHaveLength(2);
    expect(await state()).toEqual(after);
  });
});

describe.skipIf(!available)("the nudge and the database", () => {
  let db: pg.Client;
  let owner: string;
  const { url, serviceRoleKey } = stack();
  const rows = nudgeDb(adminClient({ supabaseUrl: url, supabaseServiceRoleKey: serviceRoleKey }));
  beforeAll(async () => {
    db = await open();
    await db.query("truncate fd_settings, fd_push_subscriptions cascade");
    owner = await createUser(db);
  });
  afterAll(async () => {
    await db.query("truncate fd_settings, fd_push_subscriptions cascade");
    await dropUser(db, owner);
    await db.end();
  });

  it("reads the owner's window and devices, sends once, and forgets a device that is gone", async () => {
    // No settings yet: nothing is sent.
    const posts: string[] = [];
    let sentOn: string | null = null;
    const answers = new Map<string, number>();
    const run = (now: string) =>
      nudge(
        rows,
        {
          now: () => Date.parse(now),
          fetch: async (endpoint) => {
            posts.push(endpoint);
            return { status: answers.get(endpoint) ?? 201 };
          },
        },
        { sentOn: () => sentOn, sent: (date) => void (sentOn = date) },
        { keys: generateVapidKeys(), contact: "https://feed.example.com", seed: "seed" },
      );
    expect(await run("2026-02-03T20:59:00Z")).toBeNull();
    await asUser(db, owner, async (q) => {
      await q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([
          {
            op_id: randomUUID(),
            kind: "settings.set",
            changes: { nudges: true, nudge_from: 9, nudge_to: 21, nudge_tz: "Asia/Tokyo" },
          },
        ]),
      ]);
      await q(
        "insert into fd_push_subscriptions (endpoint, p256dh, auth) values ('https://push.example.com/a', 'k', 'a'), ('https://push.example.com/gone', 'k', 'a')",
      );
    });
    expect(await rows.settings()).toEqual({
      nudges: true,
      nudge_from: 9,
      nudge_to: 21,
      nudge_days: [0, 1, 2, 3, 4, 5, 6],
      nudge_tz: "Asia/Tokyo",
    });
    answers.set("https://push.example.com/gone", 410);
    // 20:59 in Tokyo is 11:59 UTC; at 20:59 UTC it is the next morning there, before nine.
    expect(await run("2026-02-03T20:59:00Z")).toBeNull();
    expect(await run("2026-02-03T11:59:00Z")).toEqual({ sent: 1, gone: 1, date: "2026-02-03" });
    expect(posts.sort()).toEqual(["https://push.example.com/a", "https://push.example.com/gone"]);
    expect((await rows.subscriptions()).map((row) => row.endpoint)).toEqual([
      "https://push.example.com/a",
    ]);
    expect(await run("2026-02-03T11:59:30Z")).toBeNull();
    // Switched off: nothing, the next day or any.
    await asUser(db, owner, (q) =>
      q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([{ op_id: randomUUID(), kind: "settings.set", changes: { nudges: false } }]),
      ]),
    );
    expect(await run("2026-02-04T11:59:00Z")).toBeNull();
    expect(posts).toHaveLength(2);
  });
});
