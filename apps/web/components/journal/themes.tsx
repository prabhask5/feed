"use client";

// Themes over time (spec 14), in the almanac: the constellation's gatherings, each a band in
// a pencil stream across the years, so that what the thinking was about is seen to come and
// go. Worked out on the device from the sheet it keeps; nothing when meaning is off.
import { useEffect, useMemo, useState } from "react";
import { rect } from "@feed/paper";
import { Ink } from "@/components/paper/ink";
import type { ConstellationAnswer, ConstellationAsk } from "@/workers/constellation.worker";

type SheetInfo = Extract<ConstellationAnswer, { type: "sheet" }>;
const [WIDTH, HEIGHT] = [330, 130];

export function Themes() {
  const [sheet, setSheet] = useState<SheetInfo>();
  useEffect(() => {
    const worker = new Worker("/workers/constellation.js");
    worker.addEventListener("message", (event: MessageEvent<ConstellationAnswer>) => {
      if (event.data.type === "sheet") setSheet(event.data);
    });
    worker.postMessage({ type: "open", source: { kind: "journal" } } satisfies ConstellationAsk);
    return () => worker.terminate();
  }, []);
  // The bands, drawn once for a sheet: each year a column, each gathering its share of it.
  const drawn = useMemo(() => {
    if (!sheet || sheet.count === 0) return undefined;
    const totals = sheet.years.map((_, y) =>
      sheet.themes.reduce((sum, row) => sum + (row[y] ?? 0), 0),
    );
    const most = Math.max(1, ...totals);
    const column = WIDTH / sheet.years.length;
    const bands = sheet.themes.map((row, g) => {
      let d = "";
      row.forEach((count, y) => {
        if (!count) return;
        const below = sheet.themes.slice(0, g).reduce((sum, other) => sum + (other[y] ?? 0), 0);
        const [h, from] = [(count / most) * HEIGHT, (below / most) * HEIGHT];
        d += rect(y * column + 1.5, HEIGHT - from - h, column - 3, h, {
          tool: "pencil",
          seed: 500 + g * 31 + y,
        });
      });
      return d;
    });
    return { bands, totals };
  }, [sheet]);
  if (!sheet || !drawn) return null;

  return (
    <section className="themes" aria-label="Themes over time">
      <h2>Themes over time</h2>
      <figure className="histogram">
        <Ink
          box={[WIDTH, HEIGHT]}
          size={WIDTH}
          weight={1.1}
          label={`How many thoughts of each gathering in each year, from ${sheet.years[0]} to ${sheet.years.at(-1)}`}
        >
          {drawn.bands.map((d, g) => (
            <path key={g} d={d} className={`theme-band theme-${g % 5}`} />
          ))}
        </Ink>
        <figcaption>
          <span>{sheet.years[0]}</span>
          <span>{sheet.years.at(-1)}</span>
        </figcaption>
      </figure>
      <ol className="theme-names">
        {sheet.gatherings.map((each, g) => (
          <li key={g}>
            <span className={`theme-key theme-${g % 5}`} aria-hidden="true" />
            {each.words.join(" · ") || "a gathering"}{" "}
            <span className="quiet">{each.count.toLocaleString("en")}</span>
          </li>
        ))}
      </ol>
      <p className="quiet">
        The gatherings of <a href="/explore?door=constellation">the constellation</a>, lowest first,
        by the year their thoughts were written.
      </p>
    </section>
  );
}
