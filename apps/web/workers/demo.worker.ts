// The demo's journal: an invented one, put into a store of its own when the demo is opened. Making
// ten years up takes a moment, so it is done here and not on the page.
/// <reference lib="webworker" />
import { Store, type ThoughtRow } from "@feed/local";
import { type Thought } from "@feed/shared";
import { archive, generateArchive } from "@feed/shared/seed";
import { tagsOf } from "@feed/shared/tags";
import { dayNumber } from "@feed/shared/time";
import { type WeatherKind } from "@feed/shared/weather";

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

interface Ask {
  name: string;
  today: string;
  /** How long a life is made up: ten years of it, or the forty that the budgets are for. */
  years?: "demo" | "large";
}

const RECENT = 150;
const PAGE = 1500;

async function fill({ name, today, years }: Ask): Promise<void> {
  const store = await Store.open({ name });
  const thoughts = generateArchive(archive(years ?? "demo", today));
  const places = new Map(
    [...new Set(thoughts.flatMap((thought) => thought.place ?? []))].map((place, i) => [
      place,
      `00000000-0000-7000-8000-${String(i).padStart(12, "0")}`,
    ]),
  );
  const rows = [...places].map(([place, id]) => ({
    id,
    name: place,
    lat: null,
    lng: null,
    source: "device" as const,
  }));
  const bring = (from: number, to: number) =>
    store.ingest(
      {
        thoughts: thoughts
          .slice(from, to)
          .map((thought, i) => rowOf(thought, from + i + 1, places)),
        ...(from === 0 ? { places: rows } : {}),
        more: false,
        seq: thoughts.length,
      },
      { initial: { done: true, before: null, seq: thoughts.length }, seq: thoughts.length },
    );
  // The last weeks first, which are all that is looked at at once; the years come in after them.
  await bring(0, RECENT);
  self.postMessage("open");
  for (let at = RECENT; at < thoughts.length; at += PAGE) await bring(at, at + PAGE);
  self.postMessage("all");
  store.close();
}

self.addEventListener("message", (event: MessageEvent<Ask>) => {
  void fill(event.data);
});
