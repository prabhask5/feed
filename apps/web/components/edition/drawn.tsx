"use client";

// What is drawn on the sheets (spec 23): the picture of a day, the crossword, and what stands where
// there is nothing.
import { type ReactNode, useEffect, useRef } from "react";
import {
  ACROSS,
  crossword,
  type Draw,
  drawsWith,
  inkWhole,
  picture,
  type Square,
} from "@feed/press";
import { type Scene } from "@feed/shared/edition/scene";
import { EMPTY_ART } from "./empty-art";

/** A canvas that is drawn by `make`, and again whenever `subject` changes. */
function Drawn({
  className,
  label,
  subject,
  make,
  shape,
  moves,
}: {
  className: string;
  /** Its width by its height, where the drawing itself says so. */
  shape?: string;
  /** Left out when what is around it says what it is. */
  label?: string;
  /** What it is a drawing of, in a word: the same word is the same drawing. */
  subject: string;
  make: (canvas: HTMLCanvasElement) => Draw;
  /** What it is called among what goes along when stories make room. */
  moves?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(make);
  latest.current = make;
  const drawn = useRef(false);
  useEffect(() => {
    const at = canvas.current;
    if (!at) return;
    drawsWith(at, (on) => latest.current(on));
    const draw = () => {
      drawn.current = true;
      inkWhole(at);
    };
    if (drawn.current) return draw();
    // The first time each has a task of its own: a page of them at once would hold the page up.
    const later = setTimeout(draw, 0);
    return () => clearTimeout(later);
  }, [subject]);
  // Its size is its box's: a box that changes is drawn in again.
  useEffect(() => {
    const at = canvas.current as HTMLCanvasElement;
    let was = "";
    const watch = new ResizeObserver(() => {
      if (at.clientWidth === 0) return;
      const now = `${at.clientWidth} ${at.clientHeight}`;
      const first = was === "";
      if (now === was) return;
      was = now;
      if (!first) inkWhole(at);
    });
    watch.observe(at);
    return () => watch.disconnect();
  }, []);
  return (
    <canvas
      ref={canvas}
      className={className}
      data-moves={moves}
      style={shape ? { aspectRatio: shape } : undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}

export const Picture = ({ scene, label }: { scene: Scene; label: string }) => (
  <Drawn
    className="picture"
    moves="picture"
    label={label}
    subject={Object.values(scene).join()}
    make={(canvas) => picture(canvas, scene)}
  />
);

export const Crossword = ({ squares }: { squares: readonly Square[] }) => (
  <Drawn
    className="crossword"
    shape={`${ACROSS} / ${Math.ceil(squares.length / ACROSS)}`}
    subject={squares.map((square) => square[0]).join("")}
    make={(canvas) => crossword(canvas, squares)}
  />
);

/** What is said where there is nothing to show, under its own picture. */
export function Nothing({
  art,
  title,
  children,
}: {
  art: keyof typeof EMPTY_ART;
  title: string;
  children?: ReactNode;
}) {
  const Drawing = EMPTY_ART[art];
  return (
    <div className="nothing">
      <Drawing />
      <h2 className="headline">{title}</h2>
      {children && <p className="say">{children}</p>}
    </div>
  );
}
