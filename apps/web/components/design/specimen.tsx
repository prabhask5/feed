// The specimen of the art toolkit: every primitive, drawn once by day and once by night.
import {
  ATTACHMENTS,
  bars,
  blob,
  brush,
  coastline,
  crossHatch,
  curve,
  dial,
  ellipse,
  hatch,
  heat,
  line,
  mapHeight,
  ORNAMENTS,
  oval,
  paperClip,
  rect,
  rectangle,
  scribble,
  STAMP_SHAPES,
  staple,
  stipple,
  tape,
  TOOLS,
  tornEdges,
  trend,
  WEATHERS,
  type ToolName,
} from "@feed/paper";
import { Doodle, Ink, Moon, Numerals, WeatherGlyph } from "@/components/paper/ink";
import { DIRECTIONS } from "./directions";
import { StampMark } from "./thought";

const STOCKS = [
  "plain",
  "dot-grid",
  "lined",
  "graph",
  "kraft",
  "index-card",
  "watercolour",
  "black",
];
const VALUES = [3, 8, 5, 12, 9, 14, 7, 10, 4, 11];
const HOURS = [1, 0, 0, 0, 1, 2, 5, 9, 8, 6, 4, 4, 6, 5, 4, 4, 4, 5, 6, 7, 8, 9, 7, 3];

function Sheet({ theme }: { theme: "day" | "night" }) {
  const night = theme === "night";
  const chart = bars(VALUES, { width: 300, height: 110, seed: 9 });
  const cells = heat(
    Array.from({ length: 70 }, (_, i) => (i * 7 + 3) % 5),
    { columns: 14, cell: 13, seed: 5 },
  );
  const clock = dial(HOURS, { size: 130, seed: 3 });
  return (
    <div className="dz specimen" data-direction="a" data-theme={theme}>
      <section className="stock stock-plain" aria-label={`The toolkit by ${theme}`}>
        <h2>{night ? "By night" : "By day"}</h2>

        <h3>Sketchy stroke</h3>
        <div className="row">
          {(Object.keys(TOOLS) as ToolName[]).map((tool) => (
            <figure key={tool}>
              <Ink box={[150, 90]} weight={tool === "pencil" ? 1.4 : tool === "ink" ? 1.8 : 3}>
                <path d={rect(8, 8, 134, 46, { seed: 3, tool })} />
                <path d={ellipse(40, 72, 30, 12, { seed: 4, tool })} />
                <path
                  d={curve(
                    [
                      [84, 76],
                      [100, 62],
                      [118, 80],
                      [142, 66],
                    ],
                    { seed: 5, tool },
                  )}
                />
              </Ink>
              <figcaption>{tool}</figcaption>
            </figure>
          ))}
          <figure>
            <Ink box={[150, 90]}>
              <path
                className="filled"
                d={brush(
                  [
                    [10, 70],
                    [50, 20],
                    [90, 62],
                    [140, 24],
                  ],
                  { seed: 3, width: 12 },
                )}
              />
            </Ink>
            <figcaption>brush, with pressure</figcaption>
          </figure>
        </div>

        <h3>Fills</h3>
        <div className="row">
          {(
            [
              ["hatch", hatch(rectangle(4, 4, 112, 62), { seed: 2, gap: 5 })],
              ["cross-hatch", crossHatch(oval(60, 35, 56, 31), { seed: 3, gap: 5 })],
              ["scribble", scribble(rectangle(4, 4, 112, 62), { seed: 4 })],
              ["stipple", stipple(oval(60, 35, 56, 31), { seed: 5, density: 6 })],
            ] as const
          ).map(([name, d]) => (
            <figure key={name}>
              <Ink box={[120, 70]} weight={name === "stipple" ? 2 : 1.1}>
                <path d={d} />
              </Ink>
              <figcaption>{name}</figcaption>
            </figure>
          ))}
          <figure>
            <span className="wash-sample">
              <span
                className="wash"
                style={{ inset: 0, ["--wash" as string]: night ? "#35557a" : "#8fb0d2" }}
              />
            </span>
            <figcaption>watercolour wash, baked</figcaption>
          </figure>
          <figure>
            <svg viewBox="0 0 120 70" width="120" height="70" aria-hidden="true">
              <path d={blob(60, 35, 56, 30, 4)} fill="currentColor" opacity="0.25" />
            </svg>
            <figcaption>stain</figcaption>
          </figure>
        </div>

        <h3>Paper stocks, baked</h3>
        <div className="row">
          {STOCKS.map((stock) => (
            <figure key={stock}>
              <span className={`swatch stock stock-${stock}`} />
              <figcaption>{stock}</figcaption>
            </figure>
          ))}
        </div>

        <h3>Edges and attachments</h3>
        <div className="row">
          <figure>
            <span
              className="swatch wide stock stock-lined"
              style={{ clipPath: tornEdges(7, { top: 6, bottom: 6 }) }}
            />
            <figcaption>torn top and bottom</figcaption>
          </figure>
          <figure>
            <span
              className="swatch wide stock stock-graph"
              style={{ clipPath: tornEdges(9, { left: 5, right: 5 }) }}
            />
            <figcaption>torn sides</figcaption>
          </figure>
          <figure>
            <svg viewBox="0 0 84 22" width="84" height="22" aria-hidden="true">
              <path d={tape(84, 22, 3)} fill={night ? "#8a5a4a" : "#e8a38c"} opacity="0.85" />
            </svg>
            <figcaption>tape</figcaption>
          </figure>
          <figure>
            <Ink box={[22, 58]}>
              <path d={paperClip(2)} />
            </Ink>
            <figcaption>clip</figcaption>
          </figure>
          <figure>
            <span
              className="pin"
              style={{ position: "static", display: "block", color: "var(--accent)" }}
            />
            <figcaption>pin</figcaption>
          </figure>
          <figure>
            <Ink box={[24, 6]}>
              <path d={staple(24, 2)} />
            </Ink>
            <figcaption>staple</figcaption>
          </figure>
          <figure>
            <span className="swatch stock stock-index-card" style={{ position: "relative" }}>
              <span className="corner corner-tl" />
              <span className="corner corner-br" />
            </span>
            <figcaption>photo corners</figcaption>
          </figure>
          <p className="caption">Attachments a thought may wear: {ATTACHMENTS.join(", ")}.</p>
        </div>

        <h3>Stamps, inked through baked masks</h3>
        <div className="row">
          {STAMP_SHAPES.map((shape, i) => (
            <figure key={shape}>
              <StampMark
                text={shape === "circle" ? "KYOTO\n30 NOV" : "07:42 · SELLWOOD, PORTLAND"}
                seed={i + 4}
                shape={shape}
                direction={DIRECTIONS.b}
                size={shape === "circle" ? 9 : 11}
              />
              <figcaption>{shape}</figcaption>
            </figure>
          ))}
          <figure>
            <p>
              a <mark className="swiped">highlighter swipe</mark>
            </p>
            <figcaption>marker mask</figcaption>
          </figure>
        </div>

        <h3>Sky</h3>
        <div className="row">
          {Array.from({ length: 8 }, (_, i) => (
            <Moon
              key={i}
              phase={i / 8}
              seed={i + 3}
              night={night}
              size={44}
              label={`Moon phase ${i} of 8`}
            />
          ))}
          {WEATHERS.map((kind, i) => (
            <figure key={kind}>
              <WeatherGlyph kind={kind} seed={i + 5} size={44} />
              <figcaption>{kind}</figcaption>
            </figure>
          ))}
        </div>

        <h3>Year numerals, drawn</h3>
        <div className="row">
          <Numerals text="2027" seed={2027} height={70} weight={7} looseness={0.7} />
          <Numerals text="2072" seed={2072} height={70} weight={11} looseness={1.3} />
          <Numerals text="1984" seed={1984} height={70} weight={15} looseness={2} />
        </div>

        <h3>Charts</h3>
        <div className="row">
          <figure>
            <Ink box={[300, 114]} weight={1.2}>
              <path className="shade" d={chart.shade} />
              <path d={chart.outline} />
              <path
                d={trend(VALUES, { width: 300, height: 110, seed: 4 })}
                style={{ color: "var(--accent)" }}
                strokeWidth={2}
              />
            </Ink>
            <figcaption>hatched columns and an inked line</figcaption>
          </figure>
          <figure>
            <Ink box={[212, 76]} weight={0.9}>
              <path className="shade" d={cells.shade} />
              <path d={cells.outline} strokeWidth={1.8} />
            </Ink>
            <figcaption>graphite heat cells</figcaption>
          </figure>
          <figure>
            <Ink box={[130, 130]} weight={1.6}>
              <path d={clock.shade} />
              <path d={clock.outline} />
            </Ink>
            <figcaption>clock dial</figcaption>
          </figure>
        </div>

        <h3>Map sketching</h3>
        <Ink
          box={[1000, mapHeight(1000)]}
          weight={1.6}
          label="The world's coastlines in pencil"
          className="specimen-map"
        >
          <path d={coastline(1000, 5)} />
          <path d={line([60, 20], [60, 20], { seed: 1 })} />
        </Ink>

        <h3>Ornaments · {ORNAMENTS.length}</h3>
        <div className="ornaments">
          {ORNAMENTS.map((name, i) => (
            <figure key={name}>
              <Doodle name={name} seed={i + 1} size={52} />
              <figcaption>{name}</figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}

export function Specimen() {
  return (
    <>
      <Sheet theme="day" />
      <Sheet theme="night" />
    </>
  );
}
