"use client";

// The pad a sketch is drawn on (spec 09). Two canvases: the finished strokes on one, drawn
// once each; the stroke in hand on the other, drawn again every frame from its points. A pen
// presses as hard as it says; a finger presses by how fast it moves, and stops drawing once
// a pen has been seen. Two fingers move and enlarge the sheet.
import { useCallback, useEffect, useRef, useState } from "react";
import { rectangle, scribble } from "@feed/paper";
import { Doodle, Ink, once } from "@/components/paper/ink";
import {
  type Aspect,
  eraseArea,
  eraseStrokes,
  History,
  InputFilter,
  outlinePath,
  type Point,
  pressureOf,
  tiltOf,
  quantize,
  quantizeSize,
  SHEET,
  type Sketch,
  type Stroke,
  strokeOutline,
  TOOL_LOOK,
  type Tool,
} from "@feed/ink";

type Using = Tool | "rubber" | "eraser";
/** Each tool's width on the sheet, in sketch units. */
const SIZE: Record<Tool, number> = { pencil: 9, pen: 6, marker: 30 };
const ERASER = 18;
/** The pencil case, as the design draws it: each tool by its doodle. */
const CASE: { tool: Tool | "eraser"; icon: string; label: string }[] = [
  { tool: "pencil", icon: "pencil", label: "Graphite pencil" },
  { tool: "pen", icon: "feather", label: "Ink pen" },
  { tool: "marker", icon: "candle", label: "Marker" },
  { tool: "eraser", icon: "eraser", label: "Eraser" },
];
const INKS = ["graphite", "black", "ink blue", "red pencil", "ochre"];
/** A finger on the sheet: where it is, and where it came down. */
type Finger = { x: number; y: number; fromX: number; fromY: number };
const SHAPES: Aspect[] = ["square", "landscape", "portrait"];

export function SketchPad({ onChange }: { onChange: (sketch: Sketch | undefined) => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState<Aspect>("square");
  const [tool, setTool] = useState<Tool | "eraser">("pencil");
  /** The eraser takes whole strokes, and not only what is under it. */
  const [whole, setWhole] = useState(false);
  const using: Using = tool === "eraser" ? (whole ? "eraser" : "rubber") : tool;
  const [ink, setInk] = useState(0);
  const [guide, setGuide] = useState(false);
  const [, redraw] = useState(0);
  const pad = useRef({
    history: new History(),
    filter: new InputFilter(),
    /** The stroke in hand, and the pointer that is drawing it. */
    stroke: undefined as
      | { pointer: number; kind: "pen" | "touch" | "mouse"; points: Point[]; ahead: Point[] }
      | undefined,
    /** The strokes while the eraser is down: what will be committed when it comes up. */
    rubbing: undefined as Stroke[] | undefined,
    started: 0,
    frame: 0,
    /** Fingers on the sheet, by pointer: where each is. */
    fingers: new Map<number, Finger>(),
    /** The sheet's enlargement, and where it has been moved to. */
    view: { scale: 1, x: 0, y: 0 },
    pinch: undefined as
      { distance: number; scale: number; x: number; y: number; cx: number; cy: number } | undefined,
    /** A tap of several fingers: how many, when it began, and whether any has moved. */
    tap: undefined as { count: number; at: number; moved: boolean } | undefined,
    inks: [] as string[],
  });
  const using$ = useRef({ using, ink, aspect });
  useEffect(() => {
    using$.current = { using, ink, aspect };
  });

  /** A canvas ready to be drawn on in sketch units, whatever its size in pixels. */
  const prepare = useCallback((canvas: HTMLCanvasElement | null, shape: Aspect) => {
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return null;
    const [width] = SHEET[shape];
    context.setTransform(canvas.width / width, 0, 0, canvas.width / width, 0, 0);
    return context;
  }, []);
  const fill = useCallback(
    (
      context: CanvasRenderingContext2D,
      stroke: Pick<Stroke, "tool" | "ink" | "size" | "points">,
      finished: boolean,
    ) => {
      const d = outlinePath(strokeOutline(stroke, finished));
      if (!d) return;
      context.globalAlpha = TOOL_LOOK[stroke.tool].opacity;
      context.fillStyle = pad.current.inks[stroke.ink] ?? "#000";
      context.fill(new Path2D(d));
      context.globalAlpha = 1;
    },
    [],
  );
  /** Draws every finished stroke again: after an undo, the eraser, or a change of size. */
  const paint = useCallback(
    (strokes: Stroke[]) => {
      const shape = using$.current.aspect;
      const context = prepare(done.current, shape);
      if (!context) return;
      context.clearRect(0, 0, ...SHEET[shape]);
      for (const stroke of strokes) fill(context, stroke, true);
    },
    [fill, prepare],
  );
  const tell = useCallback(() => {
    const strokes = pad.current.history.strokes;
    onChange(strokes.length ? { aspect: using$.current.aspect, strokes } : undefined);
    redraw((n) => n + 1);
  }, [onChange]);

  // The canvases are as many pixels as the sheet is on this screen; the inks are the theme's.
  useEffect(() => {
    const box = sheet.current;
    const state = pad.current;
    if (!box) return;
    const size = () => {
      const style = getComputedStyle(box);
      pad.current.inks = INKS.map((_, i) => style.getPropertyValue(`--sketch-${i}`).trim());
      const ratio = Math.min(3, devicePixelRatio || 1);
      for (const canvas of [done.current, live.current]) {
        if (!canvas) continue;
        canvas.width = Math.round(box.clientWidth * ratio);
        canvas.height = Math.round(box.clientHeight * ratio);
      }
      paint(pad.current.history.strokes);
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(box);
    const theme = matchMedia("(prefers-color-scheme: dark)");
    theme.addEventListener("change", size);
    return () => {
      watch.disconnect();
      theme.removeEventListener("change", size);
      cancelAnimationFrame(state.frame);
    };
  }, [aspect, paint]);

  /** Where on the sheet a pointer is, in sketch units. */
  const place = (event: { clientX: number; clientY: number }): [number, number] => {
    const box = (live.current as HTMLCanvasElement).getBoundingClientRect();
    const [width, height] = SHEET[using$.current.aspect];
    return [
      ((event.clientX - box.left) / box.width) * width,
      ((event.clientY - box.top) / box.height) * height,
    ];
  };
  const point = (
    event: PointerEvent,
    kind: "pen" | "touch" | "mouse",
    before: Point | undefined,
  ): Point => {
    const [x, y] = place(event);
    const t = event.timeStamp - pad.current.started;
    const speed = before
      ? Math.hypot(x - before[0], y - before[1]) / Math.max(1, t - before[3])
      : 0;
    const lean = tiltOf(event.tiltX, event.tiltY);
    return quantize(x, y, pressureOf(kind, event.pressure, speed, lean), t);
  };

  /** The stroke in hand, drawn again from its points and from where the pointer is about to be. */
  const drawLive = useCallback(() => {
    const p = pad.current;
    p.frame = 0;
    const shape = using$.current.aspect;
    const context = prepare(live.current, shape);
    if (!context) return;
    context.clearRect(0, 0, ...SHEET[shape]);
    const { using: tool, ink: colour } = using$.current;
    if (p.stroke && tool !== "rubber" && tool !== "eraser") {
      fill(
        context,
        { tool, ink: colour, size: SIZE[tool], points: [...p.stroke.points, ...p.stroke.ahead] },
        false,
      );
    }
  }, [fill, prepare]);
  const later = () => {
    if (!pad.current.frame) pad.current.frame = requestAnimationFrame(drawLive);
  };

  const view = () => {
    const { scale, x, y } = pad.current.view;
    const inner = sheet.current?.firstElementChild as HTMLElement | null;
    if (inner) inner.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };

  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pad.current;
    const kind =
      event.pointerType === "pen" ? "pen" : event.pointerType === "touch" ? "touch" : "mouse";
    if (kind === "touch") {
      p.fingers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        fromX: event.clientX,
        fromY: event.clientY,
      });
      if (p.fingers.size === 1) p.tap = undefined;
      // A second finger: whatever the first was drawing is given up, and the two move the sheet.
      if (p.fingers.size >= 2) {
        p.stroke = undefined;
        p.rubbing = undefined;
        paint(p.history.strokes);
        later();
        const [a, b] = [...p.fingers.values()] as [Finger, Finger];
        p.pinch = {
          distance: Math.hypot(a.x - b.x, a.y - b.y),
          scale: p.view.scale,
          x: p.view.x,
          y: p.view.y,
          cx: (a.x + b.x) / 2,
          cy: (a.y + b.y) / 2,
        };
        p.tap = {
          count: Math.max(p.tap?.count ?? 0, p.fingers.size),
          at: p.tap?.at ?? event.timeStamp,
          moved: p.tap?.moved ?? false,
        };
        return;
      }
    }
    if (!p.filter.draws(kind, kind === "touch" ? p.fingers.size : 1)) return;
    // The stroke goes on when the pointer leaves the sheet. (A pointer the browser does not
    // know, one made by a program, cannot be held: it draws all the same.)
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* not a pointer that can be captured */
    }
    if (p.history.strokes.length === 0 && !p.stroke) p.started = event.timeStamp;
    p.stroke = {
      pointer: event.pointerId,
      kind,
      points: [point(event.nativeEvent, kind, undefined)],
      ahead: [],
    };
    const tool = using$.current.using;
    if (tool === "rubber" || tool === "eraser") rub(event.nativeEvent);
    later();
  };
  const rub = (event: PointerEvent) => {
    const p = pad.current;
    const [x, y] = place(event);
    const before = p.rubbing ?? p.history.strokes;
    const after =
      using$.current.using === "eraser"
        ? eraseStrokes(before, x, y, ERASER)
        : eraseArea(before, x, y, ERASER);
    if (after === before) return;
    p.rubbing = after;
    paint(after);
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pad.current;
    const finger = p.fingers.get(event.pointerId);
    if (finger) {
      // A tap stays where it came down; fingers that travel are moving the sheet.
      if (p.tap && Math.hypot(event.clientX - finger.fromX, event.clientY - finger.fromY) > 12)
        p.tap.moved = true;
      finger.x = event.clientX;
      finger.y = event.clientY;
      if (p.pinch && p.fingers.size >= 2) {
        const [a, b] = [...p.fingers.values()] as [Finger, Finger];
        // Up to four times its size, and never smaller than it is.
        const scale = Math.min(
          4,
          Math.max(1, (p.pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / p.pinch.distance),
        );
        p.view =
          scale === 1
            ? { scale, x: 0, y: 0 }
            : {
                scale,
                x: p.pinch.x + (a.x + b.x) / 2 - p.pinch.cx,
                y: p.pinch.y + (a.y + b.y) / 2 - p.pinch.cy,
              };
        view();
        return;
      }
    }
    const stroke = p.stroke;
    if (!stroke || stroke.pointer !== event.pointerId) return;
    const native = event.nativeEvent;
    const tool = using$.current.using;
    if (tool === "rubber" || tool === "eraser") return rub(native);
    // Every place the pointer was since the last frame, not only the last one;
    // (A browser that has none to give, or gives an empty list, gives the event itself.)
    const between = native.getCoalescedEvents?.() ?? [];
    for (const each of between.length ? between : [native]) {
      stroke.points.push(point(each, stroke.kind, stroke.points.at(-1)));
    }
    // and where it is about to be, drawn now and taken back when it is known where it went.
    stroke.ahead = [];
    for (const each of native.getPredictedEvents?.() ?? []) {
      stroke.ahead.push(point(each, stroke.kind, stroke.ahead.at(-1) ?? stroke.points.at(-1)));
    }
    later();
  };
  const up = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pad.current;
    if (p.fingers.delete(event.pointerId)) {
      if (p.fingers.size < 2) p.pinch = undefined;
      // A tap of two fingers takes the last step back; of three, puts it forward again.
      if (p.fingers.size === 0 && p.tap) {
        const tap = p.tap;
        p.tap = undefined;
        if (!tap.moved && event.timeStamp - tap.at < 350) {
          paint(tap.count >= 3 ? p.history.redo() : p.history.undo());
          return tell();
        }
      }
    }
    const stroke = p.stroke;
    if (!stroke || stroke.pointer !== event.pointerId) return;
    p.stroke = undefined;
    const tool = using$.current.using;
    if (tool === "rubber" || tool === "eraser") {
      if (p.rubbing) p.history.commit(p.rubbing);
      p.rubbing = undefined;
    } else {
      const made: Stroke = {
        tool,
        ink: using$.current.ink,
        size: quantizeSize(SIZE[tool]),
        points: stroke.points,
      };
      p.history.add(made);
      // One more stroke on the finished canvas; the others are not drawn again.
      const context = prepare(done.current, using$.current.aspect);
      if (context) fill(context, made, true);
    }
    later();
    tell();
  };

  const step = (strokes: Stroke[]) => {
    paint(strokes);
    tell();
  };
  const history = pad.current.history;
  const count = history.strokes.length;
  return (
    <div className="pad">
      <div
        ref={sheet}
        className={`pad-sheet stock stock-plain${guide ? " guided" : ""}`}
        style={{ aspectRatio: `${SHEET[aspect][0]} / ${SHEET[aspect][1]}` }}
      >
        <div className="pad-inner">
          <canvas ref={done} aria-hidden="true" />
          <canvas
            ref={live}
            role="img"
            aria-label={`The sketch: ${count === 1 ? "1 stroke" : `${count} strokes`}`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          />
        </div>
      </div>
      <div className="pencil-case" role="toolbar" aria-label="Drawing tools">
        {CASE.map(({ tool: each, icon, label }, i) => (
          <button
            key={each}
            type="button"
            aria-label={label}
            aria-pressed={tool === each}
            onClick={() => setTool(each)}
          >
            <Doodle name={icon} seed={i + 31} tool="ink" size={34} />
          </button>
        ))}
        <span className="inks">
          {INKS.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={ink === i}
              style={{ color: `var(--sketch-${i})` }}
              onClick={() => setInk(i)}
            >
              <Ink box={[30, 30]} size={30} weight={2.2}>
                <path
                  d={once(`swatch|${i}`, () =>
                    scribble(rectangle(3, 3, 24, 24), { seed: i + 5, gap: 4 }),
                  )}
                />
              </Ink>
            </button>
          ))}
        </span>
        <button
          type="button"
          aria-label="Undo"
          disabled={!history.canUndo}
          onClick={() => step(history.undo())}
        >
          <Doodle name="curved-arrow" seed={41} tool="ink" size={30} className="flipped" />
        </button>
        <button
          type="button"
          aria-label="Redo"
          disabled={!history.canRedo}
          onClick={() => step(history.redo())}
        >
          <Doodle name="curved-arrow" seed={42} tool="ink" size={30} />
        </button>
      </div>
      <div className="pad-case">
        <button
          type="button"
          className="chip"
          aria-pressed={whole}
          onClick={() => setWhole((on) => !on)}
        >
          erase whole strokes
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={guide}
          onClick={() => setGuide((on) => !on)}
        >
          dots
        </button>
        {/* The sheet's shape is chosen before anything is drawn on it. */}
        {count === 0 &&
          !history.canRedo &&
          SHAPES.map((shape) => (
            <button
              key={shape}
              type="button"
              className="chip"
              aria-pressed={aspect === shape}
              onClick={() => setAspect(shape)}
            >
              {shape}
            </button>
          ))}
      </div>
    </div>
  );
}
