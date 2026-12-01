// The feed's worker: builds the rows of the whole archive and works out the height of every
// day, off the main thread. It answers at once with the rows and rough heights, then sends
// true heights newest first, so the top of the feed is exact before anyone can scroll.
import { hash } from "@feed/paper/geometry";
import { archive, archiveStart, dayCount, generateDay, type ArchiveSpec } from "@feed/shared/seed";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { thoughtHeight } from "../lib/feed/layout.ts";
import { type FromWorker, type ToWorker, type YearFacts } from "../lib/feed/protocol.ts";
import { buildRows, THOUGHT, type Rows } from "../lib/feed/rows.ts";

const scope = self as unknown as {
  onmessage: (event: MessageEvent<ToWorker>) => void;
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
};

let spec: ArchiveSpec | undefined;
let rows: Rows | undefined;
/** Counts up with every request for heights, so that an older run stops. */
let run = 0;

const pause = () => new Promise<void>((resolve) => setTimeout(resolve));
const cityOf = (place: string) => place.split(", ").at(-1) ?? place;

async function measure(width: number): Promise<void> {
  if (!spec || !rows) return;
  const mine = ++run;
  const CHUNK = 1500;
  for (let from = 0; from < rows.kinds.length; from += CHUNK) {
    const heights = rows.heights.slice(from, from + CHUNK);
    let day = -1;
    let thoughts: ReturnType<typeof generateDay> = [];
    for (let i = 0; i < heights.length; i++) {
      if (rows.kinds[from + i] !== THOUGHT) continue;
      if (rows.values[from + i] !== day) {
        day = rows.values[from + i] as number;
        // Newest first, as the rows are.
        thoughts = generateDay(spec, dateOfDay(day)).reverse();
      }
      const thought = thoughts[rows.counts[from + i] as number];
      if (thought) heights[i] = thoughtHeight(thought, hash(thought.id), width);
    }
    scope.postMessage({ type: "heights", from, heights, width }, [heights.buffer]);
    await pause();
    if (mine !== run) return;
  }
}

function yearFacts(year: number): YearFacts {
  const facts: YearFacts = { year, thoughts: 0, places: [] };
  if (!spec) return facts;
  const places = new Map<string, number>();
  const from = Math.max(dayNumber(`${year}-01-01`), dayNumber(archiveStart(spec)));
  const to = Math.min(dayNumber(`${year}-12-31`), dayNumber(spec.end));
  for (let day = from; day <= to; day++) {
    const thoughts = generateDay(spec, dateOfDay(day));
    if (thoughts.length === 0) continue;
    facts.thoughts += thoughts.length;
    facts.first ??= thoughts.find((t) => t.body);
    facts.last = thoughts.findLast((t) => t.body) ?? facts.last;
    for (const t of thoughts) {
      if (t.place) places.set(cityOf(t.place), (places.get(cityOf(t.place)) ?? 0) + 1);
    }
  }
  facts.places = [...places]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name]) => name);
  return facts;
}

scope.onmessage = ({ data }) => {
  if (data.type === "open") {
    spec = archive(data.archive, data.end);
    const start = dayNumber(archiveStart(spec));
    const end = dayNumber(spec.end);
    const made = spec;
    rows = buildRows(start, end, (day) => dayCount(made, dateOfDay(day)));
    // The newest pinned thoughts: the strip clipped above today. Looked for in the last two
    // years, which is as far back as a pin is likely to matter on the first screen.
    const pinned = [];
    for (let day = end; day > end - 730 && day >= start && pinned.length < 3; day--) {
      pinned.push(...generateDay(made, dateOfDay(day)).filter((t) => t.pinned));
    }
    scope.postMessage({
      type: "rows",
      rows: { ...rows, heights: rows.heights.slice() },
      pinned: pinned.slice(0, 3),
    });
    void measure(data.width);
  } else if (data.type === "width") {
    void measure(data.width);
  } else {
    scope.postMessage({ type: "year", facts: yearFacts(data.year) });
  }
};
