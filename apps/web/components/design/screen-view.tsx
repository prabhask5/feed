"use client";

import { Shell } from "@/components/ui/shell";
import { type Screen } from "@/lib/look";
import { DrawingSpecimen, PadSpecimen } from "./drawing";
import { Lock, Places, Search, SketchPad, TypeSpecimen, YearBook } from "./screens";

/** One screen of the design, on the demo archive. */
export function ScreenView({ screen }: { screen: Screen }) {
  return (
    <Shell bare={screen === "lock"}>
      {screen === "sketch" && <SketchPad />}
      {screen === "search" && <Search />}
      {screen === "places" && <Places />}
      {screen === "almanac" && <YearBook />}
      {screen === "lock" && <Lock />}
      {screen === "type" && <TypeSpecimen />}
      {screen === "drawing" && <DrawingSpecimen />}
      {screen === "pad" && <PadSpecimen />}
    </Shell>
  );
}
