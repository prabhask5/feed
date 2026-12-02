// The almanac's figures, worked out by plain SQL over the same invented archive that the
// TypeScript in packages/shared/src/almanac.ts counts (spec 12): a year's own days, hours and
// boundaries are those of the time zone each thought was written in, in both.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  busiestDay,
  lifeStats,
  type StatThought,
  statThought,
  yearStats,
} from "@feed/shared/almanac";
import { archive, generateArchive } from "@feed/shared/seed";
import { asUser, available, createUser, dropUser, open, type Q } from "./support/helpers.ts";

const round5 = (n: number | null) => (n === null ? null : Math.round(n * 1e5) / 1e5);
// Two years of invented thoughts, in several time zones, coordinates kept as the database keeps them.
const thoughts = generateArchive(archive("small", "2026-06-30")).map((t) => ({
  ...t,
  lat: round5(t.lat),
  lng: round5(t.lng),
}));
const stats: StatThought[] = thoughts.map(statThought);
const yearOf = (t: StatThought) => Number(t.localDate.slice(0, 4));
const years = [...new Set(stats.map(yearOf))].sort();
const perYear = years.map((year) =>
  yearStats(
    year,
    stats.filter((t) => yearOf(t) === year),
  ),
);
const life = lifeStats(perYear);
/** Minutes into a day that turns at four in the morning, in SQL, on the thought's own clock. */
const INTO = `((extract(hour from written_at at time zone tz)::int * 60 + extract(minute from written_at at time zone tz)::int - 240 + 1440) % 1440)`;
const WORDS = `cardinality(public.fd_tokens(body))`;

describe.skipIf(!available)("the almanac, by SQL", () => {
  let db: pg.Client;
  let owner: string;
  const ask = <T extends pg.QueryResultRow>(sql: string, params?: unknown[]) =>
    asUser(db, owner, (q: Q) => q<T>(sql, params));
  const one = async (sql: string, params?: unknown[]) =>
    (await ask<{ v: unknown }>(sql, params))[0]?.v;

  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
    const places = new Map(
      [...new Set(thoughts.flatMap((t) => (t.place ? [t.place] : [])))].map((name) => [
        name,
        randomUUID(),
      ]),
    );
    const sketches = thoughts.flatMap((t) => (t.sketchId ? [t.sketchId] : []));
    await asUser(db, owner, async (q) => {
      await q("insert into fd_places (id, name) select * from unnest($1::uuid[], $2::text[])", [
        [...places.values()],
        [...places.keys()],
      ]);
      await q(
        "insert into fd_sketches (id, data) select id, '1x' from unnest($1::uuid[]) as s(id)",
        [sketches],
      );
      await q(
        `insert into fd_thoughts (id, body, written_at, tz, lat, lng, place_id, sketch_id)
         select * from unnest($1::uuid[], $2::text[], $3::timestamptz[], $4::text[], $5::float8[], $6::float8[], $7::uuid[], $8::uuid[])`,
        [
          thoughts.map((t) => t.id),
          thoughts.map((t) => t.body),
          thoughts.map((t) => new Date(t.writtenAt).toISOString()),
          thoughts.map((t) => t.tz),
          thoughts.map((t) => t.lat),
          thoughts.map((t) => t.lng),
          thoughts.map((t) => (t.place ? places.get(t.place) : null)),
          thoughts.map((t) => t.sketchId),
        ],
      );
    });
  }, 60_000);
  afterAll(async () => {
    await dropUser(db, owner);
    await db.end();
  });

  it("the archive is in several time zones, and the database dates each thought as TypeScript does", async () => {
    expect(new Set(thoughts.map((t) => t.tz)).size).toBeGreaterThan(1);
    const rows = await ask<{ id: string; date: string; minutes: number }>(
      `select id, local_date::text as date, extract(hour from written_at at time zone tz)::int * 60 + extract(minute from written_at at time zone tz)::int as minutes from fd_thoughts`,
    );
    const mine = new Map(stats.map((t) => [t.id, t]));
    expect(rows).toHaveLength(stats.length);
    for (const row of rows)
      expect([row.date, row.minutes], row.id).toEqual([
        mine.get(row.id)?.localDate,
        mine.get(row.id)?.minutes,
      ]);
  });

  it.each(perYear.map((year) => [year.year, year] as const))(
    "%i: every figure of the year",
    async (year, ts) => {
      const of = `from fd_thoughts where extract(year from local_date) = ${year}`;
      expect(await one(`select count(*)::int as v ${of}`)).toBe(ts.thoughts);
      expect(await one(`select coalesce(sum(${WORDS}), 0)::int as v ${of}`)).toBe(ts.words);
      expect(
        await one(
          `select coalesce(array_agg(id order by written_at, id), '{}') as v ${of} and sketch_id is not null`,
        ),
      ).toEqual(ts.sketches);
      const pick = (order: string) => one(`select id as v ${of} order by ${order}, id limit 1`);
      expect(await pick("written_at")).toBe(ts.first?.id);
      expect(await pick("written_at desc")).toBe(ts.last?.id);
      // Earliest and latest in the day, on the thought's own clock; of equals, the one written first.
      expect(await pick(`${INTO}, written_at`)).toBe(ts.earliest?.id);
      expect(await pick(`${INTO} desc, written_at`)).toBe(ts.latest?.id);
      expect(await pick(`${WORDS} desc, written_at`)).toBe(ts.longest?.id);

      const days = await ask<{ d: string; n: number }>(
        `select local_date::text as d, count(*)::int as n ${of} group by 1`,
      );
      expect(Object.fromEntries(days.map((row) => [row.d, row.n]))).toEqual(ts.days);
      const counted = async (key: string, size: number) => {
        const counts = Array<number>(size).fill(0);
        for (const row of await ask<{ k: number; n: number }>(
          `select ${key} as k, count(*)::int as n ${of} group by 1`,
        ))
          counts[row.k] = row.n;
        return counts;
      };
      expect(await counted("extract(hour from written_at at time zone tz)::int", 24)).toEqual(
        ts.hours,
      );
      expect(await counted("extract(isodow from local_date)::int - 1", 7)).toEqual(ts.weekdays);
      expect(await counted("extract(month from local_date)::int - 1", 12)).toEqual(ts.months);

      const places = await ask<{ name: string; count: number; first: string }>(
        `select p.name, count(*)::int as count, min(t.local_date)::text as first from fd_thoughts t join fd_places p on p.id = t.place_id
       where extract(year from t.local_date) = ${year} group by p.name order by count desc, p.name collate "C"`,
      );
      expect(places).toEqual(ts.places.map(({ name, count, first }) => ({ name, count, first })));
      const tags = await ask<{ tag: string; n: number }>(
        `select tag, count(*)::int as n from fd_thoughts, unnest(tags) as tag where extract(year from local_date) = ${year} group by tag`,
      );
      expect(Object.fromEntries(tags.map((row) => [row.tag, row.n]))).toEqual(
        Object.fromEntries(ts.tags),
      );
      // The words: how often each of the year's most written was written, and how many different ones there were.
      const words = await ask<{ word: string; n: number }>(
        `select word, count(*)::int as n from fd_thoughts, unnest(public.fd_tokens(body)) as word where extract(year from local_date) = ${year} group by word`,
      );
      const inSql = new Map(words.map((row) => [row.word, row.n]));
      const most = Object.entries(ts.wordCounts).sort((a, b) => b[1] - a[1]);
      expect(most.length).toBeGreaterThan(100);
      for (const [word, count] of most) expect(inSql.get(word), word).toBe(count);
    },
  );

  it("every figure of the life", async () => {
    expect(await one("select count(*)::int as v from fd_thoughts")).toBe(life.thoughts);
    expect(await one(`select sum(${WORDS})::int as v from fd_thoughts`)).toBe(life.words);
    expect(
      await one("select count(*)::int as v from fd_thoughts where sketch_id is not null"),
    ).toBe(life.sketches);
    expect(await one("select count(distinct local_date)::int as v from fd_thoughts")).toBe(
      life.activeDays,
    );
    expect(
      await one(
        "select (max(extract(year from local_date)) - min(extract(year from local_date)) + 1)::int as v from fd_thoughts",
      ),
    ).toBe(life.yearsKept);
    const perYearSql = await ask<{ y: number; n: number }>(
      "select extract(year from local_date)::int as y, count(*)::int as n from fd_thoughts group by 1 order by 1",
    );
    expect(perYearSql.map((row) => [row.y, row.n])).toEqual(life.years);
    const pick = (order: string) =>
      one(`select id as v from fd_thoughts order by ${order}, id limit 1`);
    expect(await pick("written_at")).toBe(life.first?.id);
    expect(await pick("written_at desc")).toBe(life.last?.id);
    expect(await pick(`${INTO}, written_at`)).toBe(life.earliest?.id);
    expect(await pick(`${INTO} desc, written_at`)).toBe(life.latest?.id);
    // The busiest day, and the longest quiet between two days that have something.
    const [busy] = await ask<{ date: string; count: number }>(
      "select local_date::text as date, count(*)::int as count from fd_thoughts group by 1 order by 2 desc, 1 limit 1",
    );
    expect(busy).toEqual(life.busiest);
    expect(
      busiestDay(Object.assign({}, ...perYear.map((year) => year.days)) as Record<string, number>),
    ).toEqual(life.busiest);
    const [quiet] = await ask<{ from: string; to: string; days: number }>(
      `select (before + 1)::text as "from", (day - 1)::text as "to", (day - before - 1)::int as days
       from (select day, lag(day) over (order by day) as before from (select distinct local_date as day from fd_thoughts) d) gaps
       where day - before > 1 order by days desc, day limit 1`,
    );
    expect(quiet).toEqual(life.quiet);
    // Weeks begin on Monday, in both.
    const weeks = await ask<{ monday: string; n: number }>(
      "select date_trunc('week', local_date)::date::text as monday, count(*)::int as n from fd_thoughts group by 1",
    );
    expect(Object.fromEntries(weeks.map((row) => [row.monday, row.n]))).toEqual(life.weeks);
    // Home is the place with the most thoughts.
    const [home] = await ask<{ name: string; count: number }>(
      `select p.name, count(*)::int as count from fd_thoughts t join fd_places p on p.id = t.place_id group by p.name order by count desc, p.name collate "C" limit 1`,
    );
    expect(home).toEqual({ name: life.home?.name, count: life.home?.count });
  });
});
