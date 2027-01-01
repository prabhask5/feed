// What the web app makes of the same things: `node ios/Tests/Core/golden.mjs` writes golden.jsonl, which RulesTests.swift
// holds the app on the iPhone to. Run again after a change of a rule in packages/shared.
import { readFileSync, writeFileSync } from "node:fs";
import { backPage } from "../../../packages/shared/src/edition/back-page.ts";
import { splitThought, headlineSize } from "../../../packages/shared/src/edition/headline.ts";
import { sceneOf } from "../../../packages/shared/src/edition/scene.ts";
import { layOut } from "../../../packages/shared/src/edition/paper.ts";
import * as words from "../../../packages/shared/src/edition/words.ts";
import { openPlaces } from "../../../packages/shared/src/geo.ts";
import { generateArchive, archive } from "../../../packages/shared/src/seed.ts";
import { searchDoc } from "../../../packages/shared/src/search/doc.ts";
import { tokens, tokenSpans } from "../../../packages/shared/src/search/fold.ts";
import { SearchIndex } from "../../../packages/shared/src/search/index.ts";
import { highlights } from "../../../packages/shared/src/search/match.ts";
import { parseQuery } from "../../../packages/shared/src/search/query.ts";
import { sunDay } from "../../../packages/shared/src/sky.ts";
import { tagsOf } from "../../../packages/shared/src/tags.ts";
import { wallTime, momentAt } from "../../../packages/shared/src/time.ts";
import {
  readCsv,
  readDayOne,
  readFeed,
  readMarkdown,
  readNote,
  stableId,
  summary,
} from "../../../packages/shared/src/archive/import.ts";
import { dayPage, thoughtLine } from "../../../packages/shared/src/archive/export.ts";
import { gunzipSync } from "node:zlib";

const root = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const json = (path) => JSON.parse(read(path));
let state = 11;
const next = (n) => (state = (state * 1103515245 + 12345) % 2147483648) % n;
const pick = (list) => list[next(list.length)];

const KINDS = ["clear", "cloud", "rain", "snow", "storm", "fog", "wind", null];
const thoughts = generateArchive(archive("small", "2026-06-30"))
  .slice(-900)
  .map((t, i) => ({
    ...t,
    weather: KINDS[i % 8] ? { kind: KINDS[i % 8], temp_c: 4 } : null,
  }));
const texts = [
  ...json("tests/fixtures/tokens.json").map((t) => t.body),
  ...json("tests/fixtures/tags.json").map((t) => t.body),
  "İstanbul’da ÇAY",
  "Ünïcödé #Straße and #smørrebrød",
  "한국어 텍스트 #한국",
  "日本語、テスト。",
  "שלום #עולם",
  "e\u0301tude A\u030angstro\u0308m",
  "👩‍👩‍👧 family #👩‍👩‍👧",
  "don't — won't",
  "#",
  "##two",
  "x".repeat(100),
  "Ｆｕｌｌ ｗｉｄｔｈ",
  "ŉ ǆ ﬁ",
  "#a #b\n#c(#d)",
  "'#quoted' \"#double\"",
  "αβγ ΑΒΓ ς Σ",
];
const long = [
  "A first sentence that is not too long. " +
    "And then a story follows it, word for word. ".repeat(6),
  "Short. " + "x".repeat(200),
  "No end at all ".repeat(20),
  "Twelve char. ".padEnd(300, "y z "),
  "A line\nends here, and so. " + "more ".repeat(60),
  "Wait… what? " + "more ".repeat(60),
  "a".repeat(140) + ". " + "b ".repeat(40),
  "a".repeat(141) + ". " + "b ".repeat(40),
  "a".repeat(180),
  "a".repeat(181),
  "Is it? Yes! " + "é ".repeat(100),
];
const queries = [
  "rain",
  "-rain",
  "rai",
  "trian",
  '"the long way"',
  "#walk",
  "-#walk the",
  "in:2025",
  "in:jun",
  "in:2025-03",
  "in:2025-3-4",
  "before:2025",
  "after:2025-05",
  "at:home",
  'at:"the mead"',
  "hour:22-3",
  "hour:7",
  "has:sketch",
  "has:place",
  "is:reply",
  "is:pinned",
  "is:night",
  "weather:rain",
  "weather:hail",
  "don't",
  "in:ma",
  "“the long”",
  "café",
  "CAFE",
  "-",
  "--x",
  "foo:bar",
  "in:",
  "in: 2025",
  '"open',
  '-"the bus"',
  "hour:25",
  "before:2025-02-30",
  "- rain",
  "at:",
  "#",
  "#a-b",
  "##x",
  'in:"2025"',
  "a b c",
  "-in:2026",
  'is:"night"',
  'x:"y z"',
  '""',
];
const docs = thoughts.map(searchDoc);
const index = new SearchIndex();
for (const doc of docs) index.add(doc);
for (let i = 0; i < 260; i++) {
  const from = pick(docs);
  const own = tokens(from.body);
  const word = pick(own.length ? own : ["rain"]);
  const at = next(word.length);
  queries.push(
    [
      word,
      word.slice(0, 1 + at),
      word.slice(0, at) + word.slice(at + 1),
      word.slice(0, at) + "x" + word.slice(at),
      `"${own.slice(0, 3).join(" ")}"`,
      `in:${from.localDate.slice(0, 7)} ${word}`,
      `-${word} in:${from.localDate.slice(0, 4)}`,
      `${word} ${pick(own.length ? own : ["rain"])}`,
      `at:${pick(tokens(from.place ?? "kyoto"))}`,
    ][i % 9],
  );
}
const entry = (t) => ({
  id: t.id,
  body: t.body,
  day: t.localDate,
  minutes: wallTime(t.writtenAt, t.tz).minutes,
  writtenAt: t.writtenAt,
  place: t.place,
  weather: t.weather?.kind ?? null,
  leads: t.pinned,
  sketch: t.sketchId,
});
const entries = thoughts.map(entry);
const places = openPlaces(
  new Uint8Array(gunzipSync(read("apps/web/public/geo/places.bin"))).buffer,
);
const spots = [
  [40.6872, -73.9418],
  [55.9412, -3.1914],
  [0, -30],
  [-75, 0],
  [89.9, 10],
  [-17.8, 179.99],
  [41.5, -99.9],
  [35.01, 135.77],
  [51.5, -0.12],
  [64.15, -21.94],
  [-54.8, -68.3],
  [19.1, 72.9],
];
for (let i = 0; i < 60; i++) spots.push([next(17000) / 100 - 85, next(36000) / 100 - 180]);
const days = [
  "2000-02-29",
  "2026-01-01",
  "2026-06-21",
  "2026-12-31",
  "2027-03-14",
  "1970-01-01",
  "1969-07-20",
];
const tz = "America/New_York";
const files = {
  markdown: read("tests/fixtures/import/journal.md").toString(),
  csv: read("tests/fixtures/import/rows.csv").toString(),
  dayone: read("tests/fixtures/import/dayone.json").toString(),
};
const md = [
  files.markdown,
  "---\ndate: 2019-3-4\n---\nOne\n\nTwo\nlines\n\n## 9pm\nThree\n\nFour",
  "# Words\nmore\n\n### 21.41 ###\nx",
  "no date\r\n\r\nhere",
  "## 12am\na\n## 12:30 p.m.\nb",
];
const csv = [
  files.csv,
  'When,Note,Location,Lat,Lon\n2024-02-28 9:05,"a, ""b""\nc",Home,1.5,x\n2024-02-28T10:00:00+02:00,zoned,,,\n,,,,\nnope,z,,,\n2024-03-01,,,,\n2024-03-01Z,noon,,,',
];
const simple = (found) => ({
  ...summary(found),
  problems: found.problems.length,
  thoughts: found.thoughts.map(({ body, writtenAt, tz, place, lat, lng }) => ({
    body,
    writtenAt,
    tz,
    place: place ?? null,
    lat: lat ?? null,
    lng: lng ?? null,
  })),
});
const modified = Date.parse("2022-02-02T14:00:00Z");
const exported = thoughts.slice(0, 40).map((t, i) => ({
  id: t.id,
  body: t.body,
  written_at: new Date(t.writtenAt).toISOString(),
  tz: t.tz,
  local_date: t.localDate,
  lat: t.lat,
  lng: t.lng,
  accuracy_m: null,
  place_id: t.place ? `p${t.place}` : null,
  place: t.place,
  weather: t.weather,
  reply_to: null,
  prompt_id: i % 9 ? null : "c1",
  prompt: i % 9 ? null : "What did you walk past?",
  prompt_builtin: i % 9 === 0,
  sketch_id: null,
  pinned: t.pinned,
  source: "app",
  revision: 1,
  tags: tagsOf(t.body),
  created_at: new Date(t.writtenAt).toISOString(),
  updated_at: new Date(t.writtenAt).toISOString(),
}));
const byDay = Map.groupBy(exported, (t) => t.local_date);

const golden = {
  thoughts: thoughts.map((t) => ({
    id: t.id,
    body: t.body,
    at: t.writtenAt,
    tz: t.tz,
    day: t.localDate,
    place: t.place,
    lat: t.lat,
    lng: t.lng,
    weather: t.weather?.kind ?? null,
    pinned: t.pinned,
    sketch: t.sketchId,
    reply: t.replyTo !== null,
  })),
  words: texts.map((text) => ({
    text,
    tokens: tokens(text),
    tags: tagsOf(text),
    spans: tokenSpans(text).map((s) => [s.token, text.slice(s.start, s.end)]),
  })),
  split: [...long, ...thoughts.slice(0, 100).map((t) => t.body)].map((text) => ({
    text,
    ...splitThought(text),
    size: headlineSize(text.length),
  })),
  queries: queries.map((text) => ({
    text,
    terms: parseQuery(text).clauses.map(({ term, not }) =>
      [not ? "-" : "", ...Object.values(term)]
        .map((x) => (Array.isArray(x) ? x.join(" ") : String(x)))
        .join("|"),
    ),
    ids: index
      .search(parseQuery(text), { limit: Infinity })
      .ids.map((id) => docs.findIndex((d) => d.id === id)),
    marks: docs.slice(0, 30).map((d) =>
      highlights(parseQuery(text), d.body)
        .map(([a, b]) => d.body.slice(a, b))
        .join("/"),
    ),
  })),
  night: docs.map((d) => d.night),
  zones: [
    ...json("tests/fixtures/time-zones.json").map((z) => [Date.parse(z.at), z.tz]),
    ...thoughts.slice(0, 200).map((t) => [t.writtenAt, t.tz]),
  ].map(([at, zone]) => {
    const wall = wallTime(at, zone);
    return {
      at,
      tz: zone,
      day: wall.date,
      minutes: wall.minutes,
      back: momentAt(wall.date, wall.minutes, zone),
      noon: momentAt(wall.date, 150, zone),
    };
  }),
  dates: days.map((day) => ({
    day,
    long: words.longDate(day),
    moon: words.moonOn(day),
    moonName: words.moonName(day),
    weekday: words.weekday(day),
  })),
  moons: Array.from({ length: 60 }, (_, i) =>
    words.moonName(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)),
  ),
  clocks: [0, 59, 60, 719, 720, 725, 1439].map((m) => [m, words.clock(m)]),
  where: [
    "Home",
    "work",
    "Outside",
    "Out",
    "Train, line 4",
    "Café",
    "CAFE",
    "Bakery",
    "Lisbon, Portugal",
    "The Meadows",
    "outsider",
  ].map((p) => [p, words.where(p)]),
  scenes: [
    "Home",
    "My place",
    "The Meadows",
    "Café Nero",
    "cafe",
    "Central Station",
    "Work",
    "Leith, Edinburgh",
    "Kyōto",
    "Harbour wall",
    "Busan",
    "Out",
    null,
    "My flat",
    "Kyoto Tower",
    "Bookshops",
    "A barn",
  ].map((place, i) => ({
    place,
    ...sceneOf({ day: "2026-12-31", minutes: 61 * i, place, weather: KINDS[i % 8] }),
  })),
  sun: [
    ["2026-06-21", 55.94, -3.19],
    ["2026-12-21", 55.94, -3.19],
    ["2026-06-21", 78, 15],
    ["2026-12-21", 78, 15],
    ["2026-03-20", 0, 0],
    ["2026-09-01", -33.9, 151.2],
  ].map(([d, a, b]) => [d, a, b, sunDay(d, a, b)]),
  layouts: [...Map.groupBy(entries, (e) => e.day).values()].slice(0, 80).map((list) => {
    const { lead, columns, brief } = layOut(list);
    return {
      ids: list.map((e) => e.id),
      lead: lead.id,
      columns: columns.map((c) => c.map((e) => e.id)),
      brief: brief.map((e) => e.id),
    };
  }),
  backPages: [
    "2026-06-30",
    "2026-06-29",
    "2026-06-28",
    "2026-07-01",
    "2026-07-02",
    "2026-07-03",
  ].flatMap((today) =>
    [2026, 2025].map((year) => {
      const page = backPage(
        year,
        entries.filter((e) => e.day.startsWith(String(year))),
        today,
      );
      return {
        today,
        year,
        thoughts: page.thoughts,
        written: page.written,
        squares: page.squares.map((s) => (s === "written" ? "#" : ".")).join(""),
        clues: page.clues,
      };
    }),
  ),
  spots: spots.map(([lat, lng]) => [lat, lng, places.nameAt(lat, lng)]),
  markdown: md.map((text) => ({
    text,
    ...simple(readMarkdown(text, { tz, fileDate: "2022-02-02", modified })),
  })),
  csv: csv.map((text) => ({ text, ...simple(readCsv(text, { tz })) })),
  dayone: { text: files.dayone, ...simple(readDayOne(files.dayone, { tz })) },
  note: simple(readNote(" a note\r\nof two lines ", { tz, fileDate: "2020-05-05" })),
  ids: await Promise.all(
    [
      ["csv", "A thought", 1700000000000],
      ["markdown", "Ünï\nx", 0],
      ["notes", "x".repeat(200), 5],
    ].map(async ([format, body, writtenAt]) => [
      format,
      body,
      writtenAt,
      await stableId(format, { body, writtenAt }),
    ]),
  ),
  exported: exported.map((t) => ({ line: thoughtLine(t), day: t.local_date })),
  pages: [...byDay].slice(0, 12).map(([day, list]) => [day, dayPage(day, list)]),
};
golden.feed = {
  text: golden.exported.map((e) => e.line).join("") + "broken\n{}\n",
  problems: readFeed(golden.exported.map((e) => e.line).join("") + "broken\n{}\n").problems.length,
};
writeFileSync(new URL("golden.jsonl", import.meta.url), JSON.stringify(golden) + "\n");
console.info(Object.keys(golden).join(" "));
