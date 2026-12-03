// Drawings from the art toolkit as SVG. The geometry is computed once per (kind, seed) and
// kept, so drawing the same thing again costs nothing.
import { type ReactNode } from "react";
import {
  moon,
  numerals,
  ornament,
  threadString,
  tornEdge,
  weather,
  type Numerals,
  type ToolName,
  type Weather,
} from "@feed/paper";

const kept = new Map<string, unknown>();
/** The value for a key, computed the first time it is asked for. */
export function once<T>(key: string, make: () => T): T {
  if (!kept.has(key)) {
    if (kept.size > 4000) kept.clear();
    kept.set(key, make());
  }
  return kept.get(key) as T;
}

interface InkProps {
  /** The size of the drawing's own coordinate space. */
  box: readonly [width: number, height: number];
  /** The width it is shown at, in CSS pixels; the height follows. */
  size?: number;
  /** Stroke width, in the drawing's units. */
  weight?: number;
  /** What it is, for a screen reader. Without a label the drawing is decoration. */
  label?: string;
  className?: string;
  children: ReactNode;
}

/** An SVG that draws in the current text colour. */
export function Ink({ box, size, weight = 1.6, label, className, children }: InkProps) {
  const width = size ?? box[0];
  return (
    <svg
      className={className ? `ink ${className}` : "ink"}
      viewBox={`0 0 ${box[0]} ${box[1]}`}
      width={width}
      height={(width * box[1]) / box[0]}
      strokeWidth={weight}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {children}
    </svg>
  );
}

interface DrawnProps {
  seed: number;
  size?: number;
  weight?: number;
  tool?: ToolName;
  label?: string;
  className?: string;
}

const doodlePath = (name: string, seed: number, tool: ToolName) =>
  once(`doodle|${name}|${seed}|${tool}`, () => ornament(name, seed, tool));

/** Draws a doodle ahead of its being shown. */
export const prepareDoodle = (name: string, seed: number, tool: ToolName): void =>
  void doodlePath(name, seed, tool);

/** A margin doodle. */
export function Doodle({
  name,
  seed,
  tool = "pencil",
  size = 40,
  ...rest
}: DrawnProps & { name: string }) {
  const d = doodlePath(name, seed, tool);
  return (
    <Ink box={[100, 100]} size={size} weight={rest.weight ?? 2.2} {...rest}>
      <path d={d} />
    </Ink>
  );
}

/** The moon in its phase. On black paper the lit part is shaded instead of the dark. */
export function Moon({
  phase,
  seed,
  night,
  size = 28,
  ...rest
}: DrawnProps & { phase: number; night?: boolean }) {
  const step = Math.round(phase * 16) / 16;
  const d = once(`moon|${step}|${seed}|${night ? 1 : 0}`, () =>
    moon(step, seed, { shade: night ? "lit" : "dark" }),
  );
  return (
    <Ink box={[100, 100]} size={size} weight={rest.weight ?? 3} {...rest}>
      <path d={d} />
    </Ink>
  );
}

export function WeatherGlyph({ kind, seed, size = 28, ...rest }: DrawnProps & { kind: Weather }) {
  const d = once(`weather|${kind}|${seed}`, () => weather(kind, seed));
  return (
    <Ink box={[100, 100]} size={size} weight={rest.weight ?? 3} {...rest}>
      <path d={d} />
    </Ink>
  );
}

/** A number in hand lettering, `height` CSS pixels tall. */
export function Numerals({
  text,
  seed,
  height,
  weight = 9,
  looseness = 1,
  className,
}: {
  text: string;
  seed: number;
  height: number;
  weight?: number;
  looseness?: number;
  className?: string;
}) {
  const drawn = once<Numerals>(`numerals|${text}|${seed}|${weight}|${looseness}`, () =>
    numerals(text, { seed, weight, looseness }),
  );
  return (
    <Ink
      box={[drawn.width, drawn.height]}
      size={(height * drawn.width) / drawn.height}
      label={text}
      className={className}
    >
      <path className="filled" d={drawn.d} />
    </Ink>
  );
}

let dressed = false;
/**
 * The torn slip and the thread (spec 13), made once by the toolkit and given to the styles
 * as two custom properties: every slip and every thread on the page is then drawn by CSS
 * alone, and nothing is worked out again.
 */
export function dressSlips(): void {
  if (dressed || typeof document === "undefined") return;
  dressed = true;
  const thread = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 100" preserveAspectRatio="none"><path d="${threadString(41)}" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  const style = document.documentElement.style;
  style.setProperty("--torn", tornEdge(23));
  style.setProperty("--thread", `url("data:image/svg+xml,${encodeURIComponent(thread)}")`);
}
