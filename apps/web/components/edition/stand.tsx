"use client";

// The picture of the passcode's page (spec 05, 23): a newspaper stand before it opens, with a cat on the
// morning's papers. The shutter goes up a little with each digit, and all the way when they are right.
import { memo, useLayoutEffect, useRef, useState } from "react";

/** How much ground there is, where there is room for it. */
const GROUND = 52;
/** The awning and the cat under it. */
const LEAST = 130;
/** What is over the awning is not in the picture: the page has a clock there. */
const TOP = 48;
/** How far up the shutter goes with a full row of digits. */
const PEEK = 0.42;
const DOTS = [0.75, 1.25, 1.75];
/** Papers of these days hang inside. */
const HANGS = [6, 4, 3, 1, 5, 2, 0];

const times = <T,>(many: number, one: (i: number) => T) =>
  Array.from({ length: many }, (_, i) => one(i));

/** The picture is drawn for its place, so that the cat is never cut and the awning never stretched. */
const Drawn = memo(function Drawn({ width, height }: { width: number; height: number }) {
  const isLarge = width > 600;
  const W = isLarge ? 560 : 402;
  const H = Math.round((W * height) / width) + TOP;
  const deep = Math.max(12, Math.min(GROUND, H - TOP - LEAST));
  const ground = H - deep;
  const middle = W / 2;
  const slats = Math.floor((ground - 98) / 13);
  const front = `M24 30h${W - 48}v${ground - 30}H24z`;
  return (
    <svg viewBox={`0 ${TOP} ${W} ${H - TOP}`} aria-hidden="true">
      <defs>
        {DOTS.map((r, i) => (
          <pattern key={r} id={`stand-${i}`} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r={r} />
            <circle cx="4.5" cy="4.5" r={r} />
          </pattern>
        ))}
        <clipPath id="stand-front">
          <path d={front} />
        </clipPath>
      </defs>
      <path d={`M0 0h${W}v${ground}H0z`} fill="url(#stand-1)" />
      <path className="sheet-fill" d={front} />
      <g clipPath="url(#stand-front)">
        {times(Math.ceil((W - 48) / 50), (i) =>
          times(Math.ceil((ground - 100) / 62), (r) => (
            <g
              key={`${i} ${r}`}
              className={`paper-${HANGS[(i * 3 + r * 2) % 7]}`}
              transform={`translate(${30 + i * 50} ${112 + r * 62})`}
            >
              <path className="hangs" d="M0 0h40v50H0z" />
              <path className="ink" strokeWidth="4" d="M6 9h28" />
              <path className="ink" strokeWidth="1.2" d="M6 17h28M6 22h28M6 27h28M6 32h16" />
            </g>
          )),
        )}
        <g
          className="shutter"
          style={{ "--far": `${-Math.max(60, ground - 58) * PEEK}px` } as object}
        >
          <path className="sheet-fill" d={front} />
          <path d={front} fill="url(#stand-0)" />
          {times(slats, (i) => (
            <path
              key={i}
              className="slat"
              style={{ "--nth": i, "--up": slats - i } as object}
              d={`M24 ${84 + i * 13}h${W - 48}`}
            />
          ))}
          <path className="ink-fill" d={`M24 ${ground - 9}h${W - 48}v7H24z`} />
          <rect
            className="ink-fill"
            x={middle - 18}
            y={ground - 22}
            width="36"
            height="9"
            rx="4.5"
          />
        </g>
      </g>
      <path className="ink" strokeWidth="8" d={`M20 26V${ground}M${W - 20} 26V${ground}`} />
      <path className="sheet-fill" d={`M0 ${ground}h${W}v${deep}H0z`} />
      <path d={`M0 ${ground}h${W}v${deep}H0z`} fill="url(#stand-2)" />
      <path className="ink" strokeWidth="3" d={`M0 ${ground}h${W}`} />
      <g transform={`translate(${middle - 72} ${ground - 44})`}>
        {times(4, (i) => (
          <g key={i} className="bundle">
            <rect x={i % 2 ? 2 : 0} y={i * 13} width={i % 2 ? 142 : 146} height="13" rx="4" />
            <path strokeWidth="1" d={`M8 ${i * 13 + 6.5}h${i % 2 ? 122 : 130}`} />
          </g>
        ))}
        <path className="twine" d="M46-1V53M100-1V53" />
      </g>
      <g className="cat" transform={`translate(${middle + 4} ${ground - 44})`}>
        <g className="goes">
          <g className="breathes">
            <path className="ink-fill" d="M-42 0C-47-24-26-39 3-39C32-39 48-21 45 0Z" />
            <path className="edge" d="M12-4C10-19 24-28 36-21" />
          </g>
          <path className="edged" d="M-52-20L-50-37L-39-28L-31-29L-21-38L-18-20Z" />
          <ellipse className="edged" cx="-35" cy="-14" rx="18.5" ry="15" />
          <path className="ink-fill" d="M-50-20L-49-34L-39-26L-31-27L-22-35L-19-20Z" />
          <path
            className="edge asleep"
            strokeWidth="1.8"
            d="M-46-13q4 3.500 8 0M-32-13q4 3.500 8 0M-37-7.500l2 1.500 2-1.500"
          />
          <g className="awake">
            <ellipse className="sheet-fill" cx="-42" cy="-14" rx="5.4" ry="5.6" />
            <ellipse className="sheet-fill" cx="-28" cy="-14" rx="5.4" ry="5.6" />
            <ellipse className="ink-fill" cx="-41" cy="-14" rx="2" ry="4" />
            <ellipse className="ink-fill" cx="-27" cy="-14" rx="2" ry="4" />
          </g>
          <path className="tail" d="M40-3c13 3 17 17 9 27c-4 5-10 5-12 1" />
        </g>
      </g>
      <path className="ink" strokeWidth="4" d={`M0 50h${W}`} />
      {times(Math.ceil(W / 38) + 1, (i) => (
        <path
          key={i}
          className="scallop"
          data-dark={i % 2 === 0 || undefined}
          d={`M${i * 38} 50h38v24a19 15 0 0 1-38 0z`}
        />
      ))}
    </svg>
  );
});

export function Stand({ typed, isOpen }: { typed: number; isOpen: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 402, height: 286 });
  useLayoutEffect(() => {
    const read = () => {
      const { width, height } = (box.current?.firstElementChild as Element).getBoundingClientRect();
      if (width > 0 && height > 0) setSize({ width, height });
    };
    read();
    const watching = new ResizeObserver(read);
    watching.observe(box.current as HTMLDivElement);
    return () => watching.disconnect();
  }, []);
  return (
    <div
      className="stand"
      ref={box}
      data-open={isOpen || undefined}
      style={{ "--typed": typed } as React.CSSProperties}
    >
      <Drawn {...size} />
    </div>
  );
}
