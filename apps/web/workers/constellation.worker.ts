// The constellation, off the main thread (spec 14). The sheet (every thought a point) is
// read from what the device has kept, and fetched again from the server when it has a newer
// one; its gatherings are found and named here; and every picture of it is drawn here, into a
// bitmap that the page only shows. Two hundred thousand points never touch the main thread.
/// <reference lib="webworker" />
import { Store } from "@feed/local";
import {
  distinctiveWords,
  type Gathering,
  gatherings,
  MAP_ROW,
  readSheet,
  type Sheet,
  sheetId,
  themes,
  yearOfDay,
} from "@feed/shared/constellation";
import { mix, rng } from "@feed/shared/rng";
import { archive, type ArchiveName, generateArchive } from "@feed/shared/seed";

export type ConstellationAsk =
  | {
      type: "open";
      source: { kind: "journal" } | { kind: "demo"; archive: ArchiveName; end: string };
    }
  | {
      type: "draw";
      id: number;
      width: number;
      height: number;
      /** The middle of the picture on the sheet, and how many times larger than the whole sheet fitted. */
      cx: number;
      cy: number;
      scale: number;
      /** Only thoughts up to this day (from 1970) are drawn. */
      until: number;
      /** A colour for each year, from the first year of the sheet. */
      colours: string[];
    }
  | { type: "pick"; id: number; x: number; y: number; within: number; until: number };
export type ConstellationAnswer =
  | {
      type: "sheet";
      count: number;
      /** Where it came from; "none" with why there is none. */
      from: "kept" | "server" | "demo" | "none";
      why?: "off" | "offline" | "empty";
      fittedAt?: string;
      days: [first: number, last: number];
      years: number[];
      gatherings: (Gathering & { words: string[] })[];
      /** How many thoughts of each gathering in each of `years`. */
      themes: number[][];
    }
  | {
      type: "drawn";
      id: number;
      bitmap: ImageBitmap;
      cx: number;
      cy: number;
      scale: number;
      ms: number;
      drawn: number;
    }
  | { type: "picked"; id: number; thought: string | null };

const post = (answer: ConstellationAnswer, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(answer, transfer);

let sheet: Sheet | undefined;
/** The entries of each year, in the order of their days. */
let byYear: Uint32Array[] = [];
let firstYear = 0;
let canvas: OffscreenCanvas | undefined;

function hold(next: Sheet): { days: [number, number]; years: number[] } {
  sheet = next;
  const years = new Map<number, number[]>();
  let [first, last] = [65535, 0];
  for (let i = 0; i < next.count; i++) {
    const day = next.days[i] as number;
    [first, last] = [Math.min(first, day), Math.max(last, day)];
    const year = yearOfDay(day);
    const list = years.get(year);
    if (list) list.push(i);
    else years.set(year, [i]);
  }
  const all = [...years.keys()].sort((a, b) => a - b);
  firstYear = all[0] ?? 0;
  byYear = Array.from({ length: (all.at(-1) ?? firstYear) - firstYear + 1 }, (_, y) =>
    Uint32Array.from(
      (years.get(firstYear + y) ?? []).sort(
        (a, b) => (next.days[a] as number) - (next.days[b] as number),
      ),
    ),
  );
  return { days: next.count ? [first, last] : [0, 0], years: byYear.map((_, y) => firstYear + y) };
}

/** Tells the page of the sheet in hand: its gatherings, each with the words that set it apart. */
async function tell(
  from: "kept" | "server" | "demo",
  fittedAt: string | undefined,
  bodiesOf: (entries: number[]) => Promise<string[]>,
): Promise<void> {
  if (!sheet) return;
  const { days, years } = hold(sheet);
  const { found, of } = gatherings(sheet);
  // Some of each gathering's thoughts, spread through it, are read for its words.
  const some: number[][] = found.map(() => []);
  const step = Math.max(1, Math.floor(sheet.count / (found.length * 400)));
  for (let i = 0; i < sheet.count; i += step) {
    const list = some[of[i] as number] as number[];
    if (list.length < 200) list.push(i);
  }
  const words = distinctiveWords(await Promise.all(some.map((entries) => bodiesOf(entries))));
  post({
    type: "sheet",
    count: sheet.count,
    from,
    fittedAt,
    days,
    years,
    gatherings: found.map((each, c) => ({ ...each, words: words[c] ?? [] })),
    themes: themes(sheet, of, found.length).counts,
  });
}

async function openJournal(): Promise<void> {
  const store = await Store.open();
  const bodiesOf = async (entries: number[]) => {
    const rows = await store.many(entries.map((i) => sheetId(sheet as Sheet, i)));
    return rows.filter((row) => !row.deleted_at).map((row) => row.body);
  };
  if (!(await store.settings()).meaning) {
    post({
      type: "sheet",
      count: 0,
      from: "none",
      why: "off",
      days: [0, 0],
      years: [],
      gatherings: [],
      themes: [],
    });
    return;
  }
  // What the device kept is shown at once, with or without a network.
  const [kept] = await store.kept<{ bytes: Uint8Array; fittedAt: string }>("map:");
  if (kept && kept.bytes.length >= MAP_ROW) {
    sheet = readSheet(kept.bytes);
    await tell("kept", kept.fittedAt, bodiesOf);
  }
  // Then the server's, if it has another: laid out again, or with more thoughts on it.
  let fetched: { bytes: Uint8Array; fittedAt: string } | undefined;
  if (navigator.onLine) {
    try {
      const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
      if (session.ok) {
        const { access_token } = (await session.json()) as { access_token: string };
        const answer = await fetch("/api/v1/meaning/map", {
          headers: { Authorization: `Bearer ${access_token}` },
          cache: "no-store",
        });
        if (answer.ok)
          fetched = {
            bytes: new Uint8Array(await answer.arrayBuffer()),
            fittedAt: answer.headers.get("X-Feed-Map") ?? "",
          };
      }
    } catch {
      // No server just now: what was kept is what there is.
    }
  }
  if (fetched && fetched.bytes.length >= MAP_ROW) {
    if (!kept || kept.fittedAt !== fetched.fittedAt || kept.bytes.length !== fetched.bytes.length) {
      await store.keep(new Map([["map:sheet", fetched]]), ["map:"]);
      sheet = readSheet(fetched.bytes);
      await tell("server", fetched.fittedAt, bodiesOf);
    }
  } else if (!kept) {
    post({
      type: "sheet",
      count: 0,
      from: "none",
      why: fetched ? "empty" : "offline",
      days: [0, 0],
      years: [],
      gatherings: [],
      themes: [],
    });
  }
}

/** The demo has no server to lay it out: its thoughts are set down by their first tag, a clump for each. */
async function openDemo(name: ArchiveName, end: string): Promise<void> {
  const thoughts = generateArchive(archive(name, end));
  const n = thoughts.length;
  const made: Sheet = {
    count: n,
    ids: new Uint8Array(n * 16),
    xs: new Float32Array(n),
    ys: new Float32Array(n),
    days: new Uint16Array(n),
  };
  const clumps = new Map<string, [number, number]>();
  const r = rng(41);
  thoughts.forEach((thought, i) => {
    const key = /#([\p{L}\p{N}_]+)/u.exec(thought.body)?.[1] ?? thought.body.split(/\s+/)[1] ?? "";
    let middle = clumps.get(key);
    if (!middle) {
      const turn = rng(mix(...[...key].map((c) => c.charCodeAt(0)), 7));
      const [angle, far] = [turn.next() * Math.PI * 2, 0.25 + turn.next() * 0.55];
      middle = [Math.cos(angle) * far, Math.sin(angle) * far];
      clumps.set(key, middle);
    }
    // Scattered about the middle of its clump, thicker towards it.
    const [angle, far] = [r.next() * Math.PI * 2, (r.next() + r.next() + r.next()) / 3 - 0.5];
    made.xs[i] = Math.max(-1, Math.min(1, middle[0] + Math.cos(angle) * far * 0.3));
    made.ys[i] = Math.max(-1, Math.min(1, middle[1] + Math.sin(angle) * far * 0.3));
    const [year, month, day] = thought.localDate.split("-").map(Number) as [number, number, number];
    made.days[i] = Math.max(
      0,
      Math.min(65535, Math.round(Date.UTC(year, month - 1, day) / 86_400_000)),
    );
    const hex = thought.id.replaceAll("-", "");
    for (let b = 0; b < 16; b++)
      made.ids[i * 16 + b] = Number.parseInt(hex.slice(b * 2, b * 2 + 2), 16);
  });
  sheet = made;
  await tell("demo", undefined, async (entries) =>
    entries.map((i) => (thoughts[i] as { body: string }).body),
  );
}

/** How large a point is drawn: a pixel or two with the whole sheet in view, more as it is come closer to. */
const pointSize = (scale: number) =>
  Math.max(1.4, Math.min(7, 1.4 + Math.log2(Math.max(1, scale)) * 1.3));

function draw(ask: Extract<ConstellationAsk, { type: "draw" }>): void {
  if (!sheet) return;
  const began = performance.now();
  canvas ??= new OffscreenCanvas(ask.width, ask.height);
  if (canvas.width !== ask.width || canvas.height !== ask.height) {
    canvas.width = ask.width;
    canvas.height = ask.height;
  }
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  ctx.clearRect(0, 0, ask.width, ask.height);
  const [w, h] = [ask.width, ask.height];
  // One unit of the sheet in pixels: the whole sheet fits the shorter side, with a margin.
  const k = (ask.scale * Math.min(w, h) * 0.92) / 2;
  const size = pointSize(ask.scale) * (ask.width > 1200 ? 1.5 : 1);
  const [xs, ys, days] = [sheet.xs, sheet.ys, sheet.days];
  let drawn = 0;
  byYear.forEach((entries, y) => {
    ctx.fillStyle = ask.colours[y] ?? ask.colours.at(-1) ?? "#000";
    const round = size > 3;
    if (round) ctx.beginPath();
    for (let e = 0; e < entries.length; e++) {
      const i = entries[e] as number;
      // In the order of their days: past the day asked for, the rest of the year is later still.
      if ((days[i] as number) > ask.until) break;
      const px = ((xs[i] as number) - ask.cx) * k + w / 2;
      const py = ((ys[i] as number) - ask.cy) * k + h / 2;
      if (px < -size || py < -size || px > w + size || py > h + size) continue;
      if (round) {
        ctx.moveTo(px + size / 2, py);
        ctx.arc(px, py, size / 2, 0, Math.PI * 2);
      } else ctx.fillRect(px - size / 2, py - size / 2, size, size);
      drawn++;
    }
    if (round) ctx.fill();
  });
  const bitmap = canvas.transferToImageBitmap();
  post(
    {
      type: "drawn",
      id: ask.id,
      bitmap,
      cx: ask.cx,
      cy: ask.cy,
      scale: ask.scale,
      ms: performance.now() - began,
      drawn,
    },
    [bitmap],
  );
}

function pick(ask: Extract<ConstellationAsk, { type: "pick" }>): void {
  let [best, least] = [-1, ask.within ** 2];
  if (sheet)
    for (let i = 0; i < sheet.count; i++) {
      if ((sheet.days[i] as number) > ask.until) continue;
      const d = ((sheet.xs[i] as number) - ask.x) ** 2 + ((sheet.ys[i] as number) - ask.y) ** 2;
      if (d < least) [best, least] = [i, d];
    }
  post({ type: "picked", id: ask.id, thought: best >= 0 && sheet ? sheetId(sheet, best) : null });
}

let opened: Promise<void> | undefined;
self.addEventListener("message", (event: MessageEvent<ConstellationAsk>) => {
  const ask = event.data;
  if (ask.type === "open") {
    opened ??=
      ask.source.kind === "demo" ? openDemo(ask.source.archive, ask.source.end) : openJournal();
    return;
  }
  if (ask.type === "draw") draw(ask);
  else pick(ask);
});
