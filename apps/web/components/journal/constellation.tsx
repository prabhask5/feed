"use client";

// The constellation (spec 14): every thought a point on a sheet, near the thoughts it is
// like; gatherings circled in pencil and named by their words; coloured by year; and a
// slider that plays the life's thinking back from its first day. The points are drawn in a
// worker into a bitmap. While a finger moves, the page only moves that bitmap (a transform),
// and asks for a fresh one, so two hundred thousand points never hold the main thread.
import { useEffect, useMemo, useRef, useState } from "react";
import { ellipse } from "@feed/paper";
import type { ArchiveName } from "@feed/shared/seed";
import type { ConstellationAnswer, ConstellationAsk } from "@/workers/constellation.worker";

type SheetInfo = Extract<ConstellationAnswer, { type: "sheet" }>;
interface View {
  cx: number;
  cy: number;
  scale: number;
}
const WHOLE: View = { cx: 0, cy: 0, scale: 1 };
const MAX_SCALE = 40;
const dateOf = (day: number) => new Date(Date.UTC(1970, 0, 1) + day * 86_400_000);
const said = (day: number) =>
  dateOf(day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** A colour for each year: from the oldest ink, through the middle one, to the newest. */
function yearColours(count: number, host: Element): string[] {
  const style = getComputedStyle(host);
  const stops = ["--sketch-2", "--sketch-4", "--sketch-3"].map((name) => {
    const hex = style.getPropertyValue(name).trim() || "#444444";
    return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  }) as [number[], number[], number[]];
  return Array.from({ length: count }, (_, y) => {
    const t = count > 1 ? y / (count - 1) : 1;
    const [from, to, part] =
      t < 0.5 ? [stops[0], stops[1], t * 2] : [stops[1], stops[2], t * 2 - 1];
    return `rgb(${from.map((c, i) => Math.round(c + ((to[i] as number) - c) * part)).join(",")})`;
  });
}

export function Constellation({
  source,
}: {
  source?: { kind: "demo"; archive: ArchiveName; end: string };
}) {
  const [sheet, setSheet] = useState<SheetInfo>();
  const [until, setUntil] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const worker = useRef<Worker | undefined>(undefined);
  /** Where the picture is being looked at, where the bitmap on screen was drawn, and what is being drawn. */
  const state = useRef({
    view: { ...WHOLE },
    shown: { ...WHOLE },
    asked: 0,
    /** There is a sheet to draw: before there is, the worker is asked for nothing. */
    ready: false,
    busy: false,
    again: false,
    until: 65535,
    colours: [] as string[],
    size: [0, 0] as [number, number],
    picks: new Map<number, (thought: string | null) => void>(),
  });

  /** One unit of the sheet in CSS pixels at a scale. */
  const unit = (scale: number) => (scale * Math.min(...state.current.size) * 0.92) / 2;
  /** Moves what is on screen to where the view now is: the bitmap by a transform, the circles and their words too. */
  const lay = () => {
    const s = state.current;
    const [w, h] = s.size;
    if (canvas.current) {
      const ratio = s.view.scale / s.shown.scale;
      const k = unit(s.view.scale);
      canvas.current.style.transform = `translate(${(s.shown.cx - s.view.cx) * k}px, ${(s.shown.cy - s.view.cy) * k}px) scale(${ratio})`;
    }
    if (over.current) {
      const k = unit(s.view.scale);
      // The circles are drawn once, a thousand units to the sheet's one; this sets them on it.
      over.current.style.transform = `translate(${w / 2 - s.view.cx * k}px, ${h / 2 - s.view.cy * k}px) scale(${k / 1000})`;
      over.current.style.setProperty("--unscale", String(1000 / k));
    }
  };
  /** Asks the worker for the picture as it should now be. One at a time: the latest asked for is the next drawn. */
  const ask = () => {
    const s = state.current;
    if (!worker.current || !s.ready || s.size[0] === 0) return;
    if (s.busy) return void (s.again = true);
    s.busy = true;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    worker.current.postMessage({
      type: "draw",
      id: ++s.asked,
      width: Math.round(s.size[0] * dpr),
      height: Math.round(s.size[1] * dpr),
      ...s.view,
      until: s.until,
      colours: s.colours,
    } satisfies ConstellationAsk);
  };
  const move = (next: View) => {
    const scale = Math.max(1, Math.min(MAX_SCALE, next.scale));
    // The middle of the picture stays on the sheet.
    state.current.view = {
      scale,
      cx: Math.max(-1, Math.min(1, next.cx)),
      cy: Math.max(-1, Math.min(1, next.cy)),
    };
    lay();
    ask();
  };
  /** Closer or farther, keeping the point under (x, y) of the picture where it is. */
  const zoom = (factor: number, x?: number, y?: number) => {
    const s = state.current;
    const [w, h] = s.size;
    const [px, py] = [x ?? w / 2, y ?? h / 2];
    const before = unit(s.view.scale);
    const scale = Math.max(1, Math.min(MAX_SCALE, s.view.scale * factor));
    const after = unit(scale);
    // The sheet's point under the finger, before and after, is the same point.
    const [sx, sy] = [s.view.cx + (px - w / 2) / before, s.view.cy + (py - h / 2) / before];
    move({ scale, cx: sx - (px - w / 2) / after, cy: sy - (py - h / 2) / after });
  };

  useEffect(() => {
    const made = new Worker("/workers/constellation.js");
    worker.current = made;
    const renderer = canvas.current?.getContext("bitmaprenderer");
    made.addEventListener("message", (event: MessageEvent<ConstellationAnswer>) => {
      const answer = event.data;
      const s = state.current;
      if (answer.type === "sheet") {
        s.colours = host.current ? yearColours(answer.years.length, host.current) : [];
        s.until = answer.days[1];
        s.ready = answer.count > 0;
        setSheet(answer);
        setUntil(answer.days[1]);
        return ask();
      }
      if (answer.type === "picked") {
        s.picks.get(answer.id)?.(answer.thought);
        return void s.picks.delete(answer.id);
      }
      // A new picture: shown as it is, and set where the view has since gone.
      renderer?.transferFromImageBitmap(answer.bitmap);
      s.shown = { cx: answer.cx, cy: answer.cy, scale: answer.scale };
      host.current?.setAttribute("data-drawn", String(answer.drawn));
      host.current?.setAttribute("data-draw-ms", String(Math.round(answer.ms)));
      lay();
      s.busy = false;
      if (s.again) {
        s.again = false;
        ask();
      }
    });
    made.postMessage({
      type: "open",
      source: source ?? { kind: "journal" },
    } satisfies ConstellationAsk);
    // The picture is as large as its room, and is drawn again when the room changes.
    const room = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      state.current.size = [Math.round(width), Math.round(height)];
      lay();
      ask();
    });
    if (host.current) room.observe(host.current);
    return () => {
      room.disconnect();
      made.terminate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The slider, and playing the years back.
  useEffect(() => {
    if (until === undefined) return;
    state.current.until = until;
    ask();
  }, [until]);
  useEffect(() => {
    if (!playing || !sheet) return;
    const [first, last] = sheet.days;
    // The whole life in about ten seconds, however long it was.
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const day = Math.round(first + (last - first) * Math.min(1, (now - began) / 10_000));
      setUntil(day);
      if (day >= last) return setPlaying(false);
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, sheet]);

  // Fingers: one moves the sheet, two bring it closer; a tap that did not move opens the thought there.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef<{ x: number; y: number; moved: boolean }>(undefined);
  const where = (event: { clientX: number; clientY: number }) => {
    const box = (host.current as HTMLDivElement).getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const down = (event: React.PointerEvent) => {
    fingers.current.set(event.pointerId, where(event));
    tap.current = fingers.current.size === 1 ? { ...where(event), moved: false } : undefined;
  };
  const drag = (event: React.PointerEvent) => {
    const before = fingers.current.get(event.pointerId);
    if (!before) return;
    const now = where(event);
    const s = state.current;
    if (fingers.current.size === 1) {
      if (tap.current && Math.hypot(now.x - tap.current.x, now.y - tap.current.y) > 6)
        tap.current.moved = true;
      const k = unit(s.view.scale);
      move({
        ...s.view,
        cx: s.view.cx - (now.x - before.x) / k,
        cy: s.view.cy - (now.y - before.y) / k,
      });
    } else {
      const [other] = [...fingers.current]
        .filter(([id]) => id !== event.pointerId)
        .map(([, at]) => at) as [{ x: number; y: number }];
      const [was, is] = [
        Math.hypot(before.x - other.x, before.y - other.y),
        Math.hypot(now.x - other.x, now.y - other.y),
      ];
      if (was > 0) zoom(is / was, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    fingers.current.set(event.pointerId, now);
  };
  const up = (event: React.PointerEvent) => {
    fingers.current.delete(event.pointerId);
    const tapped = tap.current;
    tap.current = undefined;
    if (!tapped || tapped.moved || !worker.current) return;
    const s = state.current;
    const k = unit(s.view.scale);
    const id = ++s.asked;
    s.picks.set(id, (thought) => thought && !source && location.assign(`/t/${thought}`));
    worker.current.postMessage({
      type: "pick",
      id,
      x: s.view.cx + (tapped.x - s.size[0] / 2) / k,
      y: s.view.cy + (tapped.y - s.size[1] / 2) / k,
      // A finger's width about the tap.
      within: 14 / k,
      until: s.until,
    } satisfies ConstellationAsk);
  };
  // The wheel, where there is one. (Not passive: the page must not scroll under it.)
  useEffect(() => {
    const room = host.current;
    if (!room) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(Math.exp(-event.deltaY / 300), ...Object.values(where(event)));
    };
    room.addEventListener("wheel", wheel, { passive: false });
    return () => room.removeEventListener("wheel", wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const keys = (event: React.KeyboardEvent) => {
    const s = state.current;
    const step = 0.25 / s.view.scale;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => move({ ...s.view, cx: s.view.cx - step }),
      ArrowRight: () => move({ ...s.view, cx: s.view.cx + step }),
      ArrowUp: () => move({ ...s.view, cy: s.view.cy - step }),
      ArrowDown: () => move({ ...s.view, cy: s.view.cy + step }),
      "+": () => zoom(1.5),
      "=": () => zoom(1.5),
      "-": () => zoom(1 / 1.5),
      "0": () => move(WHOLE),
    };
    if (!moves[event.key]) return;
    event.preventDefault();
    moves[event.key]?.();
  };

  // The circles are drawn once for a sheet, in pencil, and only moved after.
  const circles = useMemo(
    () =>
      (sheet?.gatherings ?? []).map((each, i) => ({
        ...each,
        d: ellipse(each.x * 1000, each.y * 1000, each.r * 1000, each.r * 1000 * 0.92, {
          tool: "pencil",
          seed: 30 + i,
        }),
      })),
    [sheet],
  );
  const none =
    sheet?.from === "none"
      ? sheet.why === "off"
        ? "Meaning is switched off. Switch it on in settings, and your server will lay your thoughts out here."
        : sheet.why === "offline"
          ? "The constellation is laid out by your server, and this device has not fetched it yet. It will be kept here once it has."
          : "Your server has not laid the constellation out yet. It reads the thoughts first; look again in a few minutes."
      : undefined;

  return (
    <div
      className="constellation"
      data-state={sheet ? (none ? "none" : "ready") : "reading"}
      data-from={sheet?.from}
    >
      {/* Room is kept for what is said, above a picture of a size that does not change. */}
      <p className="quiet constellation-said" role="status">
        {sheet && !none
          ? `${sheet.count.toLocaleString("en")} thoughts, in ${sheet.gatherings.length} gatherings${sheet.from === "kept" ? " (as this device last had them)" : ""}`
          : (none ?? "")}
      </p>
      <div
        ref={host}
        className="constellation-sheet"
        tabIndex={0}
        role="application"
        aria-label="The constellation of your thoughts: arrow keys move, plus and minus bring it closer and farther"
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
        onKeyDown={keys}
      >
        <canvas ref={canvas} aria-hidden="true" />
        <div ref={over} className="constellation-over" aria-hidden="true">
          <svg viewBox="-1100 -1100 2200 2200" width="2200" height="2200">
            {circles.map((each, i) => (
              <path key={i} d={each.d} />
            ))}
          </svg>
          {circles.map((each, i) => (
            <span key={i} style={{ left: each.x * 1000, top: (each.y - each.r) * 1000 }}>
              {each.words.join(" · ")}
            </span>
          ))}
        </div>
      </div>
      {sheet && !none && until !== undefined && (
        <>
          <div className="constellation-keys">
            <button type="button" className="chip" onClick={() => zoom(1.6)}>
              closer
            </button>
            <button type="button" className="chip" onClick={() => zoom(1 / 1.6)}>
              farther
            </button>
            <button type="button" className="chip" onClick={() => move(WHOLE)}>
              the whole sheet
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={playing}
              onClick={() => {
                if (!playing && until >= sheet.days[1]) setUntil(sheet.days[0]);
                setPlaying(!playing);
              }}
            >
              {playing ? "stop" : "play it back"}
            </button>
          </div>
          <label className="constellation-time">
            <span>up to {said(until)}</span>
            <input
              type="range"
              min={sheet.days[0]}
              max={sheet.days[1]}
              value={until}
              aria-label="Thoughts up to"
              onChange={(event) => {
                setPlaying(false);
                setUntil(Number(event.target.value));
              }}
            />
          </label>
          <p className="constellation-years" aria-hidden="true">
            <span>{sheet.years[0]}</span>
            <span className="constellation-ramp" />
            <span>{sheet.years.at(-1)}</span>
          </p>
          <ul className="constellation-names" aria-label="Gatherings">
            {sheet.gatherings.map((each, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="chip"
                  onClick={() =>
                    move({ cx: each.x, cy: each.y, scale: Math.min(MAX_SCALE, 0.7 / each.r) })
                  }
                >
                  {each.words.join(" · ") || "a gathering"}
                </button>{" "}
                <span className="quiet">{each.count.toLocaleString("en")}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
