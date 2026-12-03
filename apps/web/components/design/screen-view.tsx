"use client";

import { lazy, Suspense } from "react";
import { Shell } from "@/components/ui/shell";
import { type Screen } from "@/lib/look";
import { DrawingSpecimen, PadSpecimen } from "./drawing";
import { Lock, Places, Search, SketchPad, TypeSpecimen, YearBook } from "./screens";

// The almanac is the journal's own, with its counting: only its two screens fetch it.
const AlmanacSpecimen = lazy(() =>
  import("./almanac").then((m) => ({ default: m.AlmanacSpecimen })),
);

// And the constellation its worker.
const ConstellationSpecimen = lazy(() =>
  import("./constellation").then((m) => ({ default: m.ConstellationSpecimen })),
);

/** One screen of the design, on the demo archive. */
export function ScreenView({ screen }: { screen: Screen }) {
  return (
    <Shell
      bare={screen === "lock"}
      tab={
        screen === "search"
          ? "search"
          : screen === "places" || screen === "constellation"
            ? "explore"
            : screen === "almanac" || screen === "life" || screen === "yearbook"
              ? "almanac"
              : undefined
      }
    >
      {screen === "sketch" && <SketchPad />}
      {screen === "search" && <Search />}
      {screen === "places" && <Places />}
      {screen === "almanac" && <YearBook />}
      {screen === "lock" && <Lock />}
      {screen === "type" && <TypeSpecimen />}
      {screen === "drawing" && <DrawingSpecimen />}
      {screen === "pad" && <PadSpecimen />}
      {screen === "constellation" && (
        <Suspense>
          <ConstellationSpecimen />
        </Suspense>
      )}
      {(screen === "life" || screen === "yearbook") && (
        <Suspense>
          <AlmanacSpecimen book={screen === "yearbook"} />
        </Suspense>
      )}
    </Shell>
  );
}
