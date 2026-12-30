// The demo's thoughts (spec 18): an invented journal, the server that keeps it, and the engine that
// keeps the device in step with it, which is the app's own. Making ten years up takes a moment, so
// it is done here and not on the page.
/// <reference lib="webworker" />
import { encodeSketch } from "@feed/ink";
import {
  type Op,
  type PullPage,
  type Settings,
  Store,
  Sync,
  type ThoughtRow,
  type Transport,
  uuidv7,
  Wire,
} from "@feed/local";
import { MemoryServer } from "@feed/local/memory";
import { type Thought } from "@feed/shared";
import { archive, generateArchive } from "@feed/shared/seed";
import { AWAY, HOMES } from "@feed/shared/seed/places";
import { tagsOf } from "@feed/shared/tags";
import { dayNumber, wallTime } from "@feed/shared/time";
import { type WeatherKind } from "@feed/shared/weather";

/**
 * What the journal is when the page is opened. `years`: ten of them, on the device already.
 * `arriving`: the same, on the server alone, as on a device that is new. `few`: a handful, from
 * today. `empty`: nobody has written anything.
 */
export type Journal = "years" | "arriving" | "few" | "empty";
/** What another device of the owner's does, or the server. */
export type Happening =
  | "one more"
  | "refuses"
  | "signs out"
  | "takes back"
  /** It is asked, and does not answer; and is itself again. */
  | "stumbles"
  | "recovers";
/** A thought that is there from the start, beside the invented ones. */
export interface Written {
  body: string;
  /** Epoch milliseconds. */
  at: number;
  /** One from the Feed before this one, which had drawings. */
  drawn?: boolean;
  /** What it said before another device corrected it. */
  was?: string;
  /** It lies among what was thrown away. */
  thrown?: boolean;
}
export type DemoAsk =
  | {
      kind: "open";
      name: string;
      today: string;
      journal: Journal;
      settings: Partial<Settings>;
      written: Written[];
    }
  | { kind: "signal"; there: boolean }
  /** Nothing takes its time: a journey is on its way to one of its parts (spec 18). */
  | { kind: "hurry"; is: boolean }
  /** All of the journal is needed now, and is here with the answer. */
  | { kind: "years" }
  | { kind: "ask"; what: "total" | "revisions" | "sketch"; of?: string }
  /** Ops that another device sent. The page hears of them as it always does. */
  | { kind: "elsewhere"; ops: Op[]; quietly?: boolean }
  | { kind: "happens"; what: Happening };
type Asked = DemoAsk & { id: number };
/** "all" once every year is in, for whoever measures; and the answers. */
export type DemoTold = "open" | "all" | { id: number; answer?: unknown };

/** Where the invented places are. */
const SPOTS = [...HOMES, ...AWAY].flatMap(({ spots }) => spots);

/** An invented sky: the same all day, and snow only in winter. */
function skyOf(day: string): WeatherKind {
  const roll = (dayNumber(day) * 7919) % 10;
  if (roll < 5) return "clear";
  if (roll < 8) return "cloud";
  return roll === 9 && /-(12|01|02)-/.test(day) ? "snow" : "rain";
}

/** An invented thought as a row of the server's. */
function rowOf(thought: Thought, seq: number, places: Map<string, string>): ThoughtRow {
  const at = new Date(thought.writtenAt).toISOString();
  return {
    id: thought.id,
    body: thought.body || "A page with nothing on it but the time.",
    sketch_id: null,
    written_at: at,
    tz: thought.tz,
    local_date: thought.localDate,
    lat: null,
    lng: null,
    accuracy_m: null,
    place_id: (thought.place && places.get(thought.place)) || null,
    weather: { kind: skyOf(thought.localDate), temp_c: null },
    reply_to: null,
    prompt_id: null,
    map_x: null,
    map_y: null,
    pinned: false,
    source: thought.source,
    revision: 1,
    tags: tagsOf(thought.body),
    created_at: at,
    updated_at: at,
    deleted_at: null,
    edit_conflict: false,
    seq,
  };
}

const RECENT = 150;
const PAGE = 500;
const say = (told: DemoTold) => self.postMessage(told);

/** Today is not over: what would be written in its evening was written in the part of it there has been. */
function byNow(minutes: number): number {
  const morning = new Date().setHours(0, 0, 0, 0);
  return Math.round(morning + (minutes / 1440) * (Date.now() - morning));
}

/** Ten invented years as the server would have them, or the forty that the budgets are for. */
function invent(today: string, years: "demo" | "large") {
  const thoughts = generateArchive(archive(years, today)).map((thought) =>
    thought.localDate === today
      ? {
          ...thought,
          tz: zone(),
          writtenAt: byNow(wallTime(thought.writtenAt, thought.tz).minutes),
        }
      : thought,
  );
  const places = new Map(
    [...new Set(thoughts.flatMap((thought) => thought.place ?? []))].map((place, i) => [
      place,
      `00000000-0000-7000-8000-${String(i).padStart(12, "0")}`,
    ]),
  );
  return {
    rows: thoughts.map((thought, i) => rowOf(thought, i + 1, places)),
    places: [...places].map(([name, id]) => ({
      id,
      name,
      lat: null,
      lng: null,
      ...SPOTS.find((spot) => spot.name === name),
      source: "device" as const,
    })),
  };
}

const server = new MemoryServer();
let sync: Sync | undefined;
let online = true;
const wire = new Wire();
/** The invented server over an invented line: every call is a request like the real ones. */
function overTheLine(transport: Transport): Transport {
  const call = async <T>(name: string, asked: unknown, run: () => Promise<T>): Promise<T> => {
    const [at, from] = [Date.now(), performance.now()];
    const sent = JSON.stringify(asked).length;
    const path = `/rest/v1/rpc/${name}`;
    const note = (status: number, received: number, why?: string) =>
      wire.note(
        { at, method: "POST", path, status, ms: Math.round(performance.now() - from) },
        { sent, received },
        why,
      );
    try {
      const answer = await run();
      note(200, JSON.stringify(answer).length);
      return answer;
    } catch (error) {
      if (server.signedOut) note(401, 60);
      else note(0, 0, "no answer");
      throw error;
    }
  };
  return {
    apply: (ops) => call("fd_apply_ops", ops, () => transport.apply(ops)),
    pull: (since, lim) =>
      call<PullPage>("fd_pull", { since, lim }, () => transport.pull(since, lim)),
    pullInitial: (before, lim) =>
      call<PullPage>("fd_pull_initial", { before, lim }, () => transport.pullInitial(before, lim)),
  };
}
/** An answer takes a little longer now and then, as answers do. */
let isHurried = false;
/** The years of the journal, and whether somebody waits for them. */
let isWanted = false;
let allIn: () => void;
const years = new Promise<void>((done) => (allIn = done));
const aWhile = (usually: number) => {
  if (isHurried) return Promise.resolve();
  const by = Math.random();
  return new Promise<void>((done) =>
    setTimeout(done, usually * (0.6 + by * 0.8 + (by > 0.93 ? 4 : 0))),
  );
};

/** Puts one on the server, with what belongs to it. */
function put({ body, at, drawn, was, thrown }: Written): ThoughtRow {
  const tz = zone();
  const row = rowOf(
    {
      id: uuidv7(),
      body,
      writtenAt: at,
      tz,
      localDate: wallTime(at, tz).date,
      lat: null,
      lng: null,
      place: null,
      sketchId: null,
      replyTo: null,
      pinned: false,
      source: "app",
      revision: 1,
    } as Thought,
    0,
    new Map(),
  );
  row.weather = null;
  if (drawn) {
    row.sketch_id = uuidv7();
    server.sketches.set(row.sketch_id, { id: row.sketch_id, data: DRAWN, aspect: "landscape" });
  }
  if (was) {
    row.revision = 2;
    server.revisions.push({
      thought_id: row.id,
      revision: 1,
      body: was,
      replaced_at: new Date(at + 60_000).toISOString(),
    } as (typeof server.revisions)[number]);
  }
  if (thrown) row.deleted_at = new Date(Date.now() - 86_400_000).toISOString();
  return row;
}

async function open(ask: Asked & { kind: "open" }): Promise<void> {
  const { name, journal, settings, id } = ask;
  const store = await Store.open({ name });
  const invented = journal === "empty" ? { rows: [], places: [] } : invent(ask.today, "demo");
  const { places } = invented;
  const rows = [...ask.written.map(put), ...invented.rows]
    .sort((a, b) => Date.parse(b.written_at) - Date.parse(a.written_at))
    .map((row, i) => ({ ...row, seq: i + 1 }));
  const all = journal === "few" ? rows.slice(0, 4) : rows;
  // What the server has.
  const seq = (server.seq = rows.length);
  for (const row of all) server.thoughts.set(row.id, row);
  for (const place of places) server.places.set(place.id, { ...place, seq });
  server.settings = { ...settings, seq };
  server.slowly = () => aWhile(journal === "arriving" ? 230 : 110);

  const tabs = new BroadcastChannel(`${name}-sync`);
  sync = new Sync(store, wire.over(overTheLine(server.transport())), {
    breath: 300,
    online: () => online,
    onReach: (reached) => tabs.postMessage({ kind: "reach", reached }),
  });
  tabs.addEventListener("message", ({ data }: MessageEvent<{ kind: string }>) => {
    if (data.kind === "look") tabs.postMessage({ kind: "wire", wire: wire.look() });
    // (Not what another worker says of itself: they would answer each other for ever.)
    else if (data.kind !== "reach" && data.kind !== "wire") void sync?.kick();
  });
  wire.heard("open");
  // The real one is asked every so often too, whatever it tells by itself.
  setInterval(() => void sync?.kick(), 15_000);

  // A new device has none of it yet: the engine brings it, as it does.
  if (journal === "arriving") {
    say({ id });
    return void sync.kick();
  }
  const bring = (from: number, to: number) =>
    store.ingest(
      {
        thoughts: all.slice(from, to),
        ...(from === 0 ? { places, settings: [{ ...settings }] } : {}),
        more: false,
      },
      { initial: { done: true, before: null, seq }, ...(from === 0 ? { seq } : {}) },
    );
  // The last weeks first, which are all that is looked at at once; the years come in after them.
  await bring(0, RECENT);
  say({ id });
  // (In pieces, with room between them for what the page wants to read meanwhile. Whoever is in a
  // hurry gets there first, unless they need it.)
  for (let at = RECENT; at < all.length; at += PAGE) {
    while (isHurried && !isWanted) await new Promise((done) => setTimeout(done, 10));
    await bring(at, at + PAGE);
    await new Promise((done) => setTimeout(done, 4));
  }
  allIn();
  say("all");
}

/** As another device sends something, which it has done before the owner hears of it. */
async function elsewhere(ops: Op[], quietly = false): Promise<void> {
  const { slowly, signedOut, offline } = server;
  Object.assign(server, { slowly: undefined, signedOut: false, offline: false });
  await server.transport().apply(ops);
  Object.assign(server, { slowly, signedOut, offline });
  if (quietly) return;
  wire.heard("change");
  await sync?.kick();
}

const now = () => ({ written_at: new Date().toISOString(), tz: zone() });
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const op_id = () => uuidv7();
const FROM_ELSEWHERE = [
  "Someone on the bus is humming the same tune as yesterday.",
  "The kettle has a favourite cup and I think it knows.",
  "Left the umbrella where I will certainly need it tomorrow.",
  "A pigeon walked into the shop, looked at the prices and left.",
];
let told = 0;

const HAPPENS: Record<Happening, () => Promise<void> | void> = {
  "one more": () =>
    elsewhere([
      {
        op_id: op_id(),
        kind: "thought.create",
        thought: {
          id: uuidv7(),
          body: FROM_ELSEWHERE[told++ % FROM_ELSEWHERE.length] as string,
          ...now(),
        },
      },
    ]),
  refuses: () => {
    server.refuseNext = "The database had no room for it.";
  },
  stumbles: () => {
    server.offline = true;
    wire.heard("lost");
    return sync?.kick();
  },
  recovers: () => {
    server.offline = !online;
    if (online) wire.heard("open");
    return sync?.kick();
  },
  "signs out": () => {
    server.signedOut = true;
  },
  "takes back": () => {
    server.signedOut = false;
    return sync?.kick();
  },
};

/** The points of a line that a finger draws from one corner to the next. */
const along = (corners: [number, number][]): [number, number][] =>
  corners.flatMap(([x, y], i) => {
    const [a, b] = corners[i + 1] ?? [x, y];
    return Array.from({ length: i + 1 < corners.length ? 14 : 1 }, (_, n): [number, number] => [
      Math.round(x + ((a - x) * n) / 14 + 3 * Math.sin(n + i)),
      Math.round(y + ((b - y) * n) / 14 + 3 * Math.cos(n * 1.3 + i)),
    ]);
  });
/** A hill, a house and a sun, as somebody with a finger and no plan would. */
const DRAWN = encodeSketch({
  aspect: "landscape",
  strokes: (
    [
      [
        1,
        9,
        [
          [60, 520],
          [240, 380],
          [430, 330],
          [640, 400],
          [940, 540],
        ],
      ],
      [
        1,
        7,
        [
          [380, 340],
          [380, 220],
          [500, 220],
          [500, 345],
        ],
      ],
      [
        2,
        8,
        [
          [360, 226],
          [440, 140],
          [522, 226],
        ],
      ],
      [
        3,
        10,
        [
          [780, 150],
          [830, 120],
          [872, 158],
          [846, 206],
          [792, 200],
          [776, 154],
        ],
      ],
    ] as [number, number, [number, number][]][]
  ).map(([ink, size, points]) => ({
    tool: "pen" as const,
    ink,
    size,
    points: along(points).map(([x, y], i) => [x, y, 0.6, i * 8]),
  })),
});

async function answer(ask: Asked): Promise<void> {
  const { id } = ask;
  if (ask.kind === "open") return open(ask);
  if (ask.kind === "signal") {
    online = ask.there;
    server.offline = !online;
    wire.heard(online ? "open" : "lost");
    if (online) void sync?.kick();
  }
  if (ask.kind === "hurry") isHurried = ask.is;
  if (ask.kind === "years") {
    isWanted = true;
    await years;
  }
  if (ask.kind === "elsewhere") await elsewhere(ask.ops, ask.quietly);
  if (ask.kind === "happens") await HAPPENS[ask.what]();
  if (ask.kind === "ask") {
    const found =
      ask.what === "total"
        ? server.thoughts.size
        : ask.what === "revisions"
          ? server.revisions.filter((each) => each.thought_id === ask.of)
          : [...server.sketches.values()].filter((each) => each.id === ask.of);
    return say({ id, answer: found });
  }
  say({ id });
}

/** Forty years at once and no server, for what is measured. */
async function fill(name: string, today: string): Promise<void> {
  const store = await Store.open({ name });
  const { rows, places } = invent(today, "large");
  for (let at = 0; at < rows.length; at += PAGE)
    await store.ingest(
      { thoughts: rows.slice(at, at + PAGE), ...(at === 0 ? { places } : {}), more: false },
      { initial: { done: true, before: null, seq: rows.length }, seq: rows.length },
    );
  say("all");
  store.close();
}

self.addEventListener(
  "message",
  ({ data }: MessageEvent<Asked | { fill: string; today: string }>) => {
    void ("fill" in data ? fill(data.fill, data.today) : answer(data));
  },
);
