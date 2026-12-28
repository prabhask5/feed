// What a page shows when it has nothing to show: one cat, in four places, in the day's own ink.
// The dotted picture is never here; that one is earned by writing.
import { type ReactNode, useId } from "react";

/**
 * The scene of a picture is 342 wide, and goes on to both sides for as far as this: a page that is
 * wider than the picture is high shows more of it, and nothing is stretched.
 */
const BEYOND = 900;
export const ALL = { x: -BEYOND, width: 342 + 2 * BEYOND };

/** One of the pictures. `dots` names a field of dots: fine, middling, heavy. */
export function Art({
  label,
  height = 206,
  fills = false,
  children,
}: {
  label: string;
  height?: number;
  /** It fills the room it has, whatever of it is cut off, rather than being seen whole. */
  fills?: boolean;
  children: (dots: (weight: 0 | 1 | 2) => string) => ReactNode;
}) {
  const id = useId();
  return (
    <svg
      className="empty"
      viewBox={`0 0 342 ${height}`}
      preserveAspectRatio={fills ? "xMidYMid slice" : undefined}
      role="img"
      aria-label={label}
      data-solid
    >
      <defs>
        {[0.75, 1.25, 1.75].map((radius, weight) => (
          <pattern
            key={radius}
            id={`${id}${weight}`}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <circle className="inked-shape" cx="1.5" cy="1.5" r={radius} />
            <circle className="inked-shape" cx="4.5" cy="4.5" r={radius} />
          </pattern>
        ))}
      </defs>
      <rect className="paper-shape" {...ALL} height={height} />
      {children((weight) => `url(#${id}${weight})`)}
    </svg>
  );
}

export const Tail = ({ x, y, d }: { x: number; y: number; d: string }) => (
  <g transform={`translate(${x} ${y})`}>
    <path className="ink-line sway" d={d} strokeWidth="8" />
  </g>
);

/** The cat asleep, lying on `y`. */
const Asleep = ({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <g className="breathe">
      <path className="inked-shape" d="M-42 0C-47-24-26-39 3-39C32-39 48-21 45 0Z" />
      <path className="paper-line" d="M12-4C10-19 24-28 36-21" strokeWidth="2" />
    </g>
    <g className="inked-shape outlined" strokeWidth="2">
      <path d="M-52-20L-50-37L-39-28L-31-29L-21-38L-18-20Z" />
      <ellipse cx="-35" cy="-14" rx="18.5" ry="15" />
    </g>
    <path className="inked-shape" d="M-50-20L-49-34L-39-26L-31-27L-22-35L-19-20Z" />
    <path
      className="paper-line"
      d="M-46-13q4 3.5 8 0M-32-13q4 3.5 8 0M-37-7.5l2 1.5 2-1.5"
      strokeWidth="1.8"
    />
  </g>
);

export const range = (count: number) => Array.from({ length: count }, (_, i) => i);
/** How far the line of the stand hangs down at `x`. */
const hang = (x: number) => 66 + 11 * (1 - ((x - 171) / 157) ** 2);

/** No thoughts today: the stand is open, and there is nothing on it to sell. */
const Stand = () => (
  <Art label="A newspaper stand with one blank sheet on its line, and a cat asleep on the counter">
    {(dots) => (
      <>
        <rect {...ALL} y="30" height="122" fill={dots(1)} />
        {/* The stand, and the ones beside it. */}
        {[-2, -1, 0, 1, 2].map((stand) => (
          <g key={stand} transform={`translate(${stand * 318} 0)`}>
            <path className="ink-line" d="M12 44V206M330 44V206" strokeWidth="7" />
            <path className="ink-line" d="M14 66Q171 88 328 66" strokeWidth="2" />
            {(stand ? [46, 92, 140, 171, 214, 262, 300] : [52, 88, 206, 246, 290]).map((x) => (
              <rect
                key={x}
                className="inked-shape"
                x={x - 2.5}
                y={hang(x) - 5}
                width="5"
                height="13"
                rx="1.5"
              />
            ))}
          </g>
        ))}
        <g transform="translate(140 77)">
          <g className="flap">
            <rect className="paper-shape edged" x="-23" width="46" height="58" strokeWidth="2" />
            <path className="ink-line" d="M-17 9H17" strokeWidth="4" />
            <path className="ink-line" d="M-17 14H17" strokeWidth="1" />
            <rect className="inked-shape" x="-16" y="-5" width="5" height="12" rx="1.5" />
            <rect className="inked-shape" x="11" y="-5" width="5" height="12" rx="1.5" />
          </g>
        </g>
        <rect className="paper-shape" {...ALL} y="158" height="48" />
        <rect {...ALL} y="158" height="48" fill={dots(0)} />
        <path
          className="ink-line"
          d={range(21)
            .map((i) => `M${86 + (i - 10) * 85} 160V206`)
            .join("")}
          strokeWidth="1.5"
        />
        <rect className="inked-shape" {...ALL} y="150" height="9" />
        <Asleep x={246} y={151} />
        <Tail x={286} y={149} d="M0 0C13 3 15 19 8 31C5 37-1 39-4 35" />
        {range(46).map((n) => {
          const i = n - 18;
          return (
            <path
              key={i}
              className={`${i % 2 ? "paper-shape" : "inked-shape"} edged`}
              d={`M${i * 38} 0H${i * 38 + 38}V34a19 15 0 0 1-38 0Z`}
              strokeWidth="2"
            />
          );
        })}
      </>
    )}
  </Art>
);

/** No papers so far: every pigeonhole is empty, but one. */
const Rack = () => (
  <Art label="A rack of empty pigeonholes, with a cat asleep in one of them">
    {(dots) => (
      <>
        <rect className="inked-shape" {...ALL} height="206" />
        {range(34).map((i) => {
          const x = 14 + ((i % 17) - 7) * 107;
          const y = 16 + Math.floor(i / 17) * 93;
          return (
            <g key={i}>
              <rect className="paper-shape" x={x} y={y} width="100" height="82" />
              <rect x={x} y={y} width="100" height="82" fill={dots(i < 17 ? 0 : 1)} />
              <rect className="inked-shape" x={x} y={y} width="100" height="11" opacity="0.55" />
            </g>
          );
        })}
        <Asleep x={172} y={193} scale={0.94} />
        <Tail x={208} y={192} d="M0 0C9 3 11 7 6 12" />
      </>
    )}
  </Art>
);

/** Nothing found: it has gone to look for itself. */
const Under = () => (
  <Art label="A cat’s tail sticking out from under an open newspaper">
    {(dots) => (
      <>
        <rect {...ALL} height="164" fill={dots(0)} />
        <rect {...ALL} y="164" height="42" fill={dots(2)} />
        <path className="ink-line" d="M-900 164H1242" strokeWidth="2" />
        <path
          className="inked-shape"
          d="M206 180C204 150 226 132 250 138C274 144 280 166 276 180Z"
        />
        <Tail x={268} y={152} d="M0 0C22-6 34-26 26-46C22-57 11-58 9-50" />
        <path className="inked-shape outlined" d="M246 180q14-9 28 0Z" strokeWidth="2" />
        <path
          className="paper-shape edged"
          d="M44 182L150 52L166 58L230 182Z"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path className="inked-shape" d="M150 52L230 182L236 176L166 48Z" />
        <path
          className="ink-line"
          d="M139 80L152 86M129 92L168 109M120 103L145 114"
          strokeWidth="4"
        />
        <path
          className="ink-line"
          d="M112 114L176 142M104 124L182 158M95 134L150 158M86 145L166 180M77 156L128 178M68 166L100 180"
          strokeWidth="1.8"
          opacity="0.75"
        />
        <path className="inked-shape" d="M156 116L176 125L186 146L164 137Z" />
      </>
    )}
  </Art>
);

const PAWS = [
  [34, 66, 118],
  [60, 92, 124],
  [92, 88, 112],
  [116, 114, 124],
  [148, 108, 112],
  [172, 136, 122],
  [204, 130, 108],
  [228, 158, 118],
] as const;

const BLACK = [
  [-2, 1],
  [-3, 1],
  [-4, 4],
  [-5, 0],
  [-6, 3],
  [-7, 3],
  [-8, 5],
  [-9, 1],
  [-11, 4],
  [12, 1],
  [13, 1],
  [14, 4],
  [15, 0],
  [16, 3],
  [17, 3],
  [19, 5],
  [20, 1],
  [21, 0],
] as const;

/** Too early for clues: somebody has walked across the empty squares. */
const Grid = () => (
  <Art label="An empty crossword, a trail of paw prints, and a cat sitting at the end of it">
    {() => (
      <>
        <path
          className="ink-line"
          d={[
            ...range(61).map((i) => `M${17 + (i - 24) * 28} 19V187`),
            ...range(7).map((i) => `M-655 ${19 + i * 28}H1025`),
          ].join("")}
          strokeWidth="1.5"
        />
        {[
          [0, 5],
          [1, 5],
          [6, 0],
          [7, 0],
          [2, 0],
          [5, 1],
          [2, 4],
          // And beside it.
          ...BLACK,
        ].map(([x = 0, y = 0]) => (
          <rect
            key={`${x} ${y}`}
            className="inked-shape"
            x={17 + x * 28}
            y={19 + y * 28}
            width="28"
            height="28"
          />
        ))}
        {PAWS.map(([x, y, turn], i) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${turn})`}>
            <g className="inked-shape paw" style={{ animationDelay: `${300 + i * 170}ms` }}>
              <ellipse cy="3" rx="6.5" ry="5.5" />
              <circle cx="-7.5" cy="-3.5" r="2.6" />
              <circle cx="-2.7" cy="-7.2" r="2.7" />
              <circle cx="2.7" cy="-7.2" r="2.7" />
              <circle cx="7.5" cy="-3.5" r="2.6" />
            </g>
          </g>
        ))}
        <g transform="translate(290 192)">
          <path
            className="inked-shape outlined breathe"
            d="M-27 0C-36-28-22-58 0-60C22-58 36-28 27 0Z"
            strokeWidth="3"
          />
          <path
            className="inked-shape outlined"
            d="M-19-62L-21-88L-8-79Q0-82 8-79L21-88L19-62C16-46-16-46-19-62Z"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path className="paper-line" d="M-14-49Q0-41 14-49" strokeWidth="2" />
        </g>
        <Tail x={272} y={188} d="M0 0C-14 5-30 2-35-9C-38-17-33-23-28-20" />
      </>
    )}
  </Art>
);

export const EMPTY_ART = { today: Stand, papers: Rack, search: Under, clues: Grid } as const;
