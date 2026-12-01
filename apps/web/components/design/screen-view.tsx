"use client";

import { today } from "@/lib/demo/archive";
import { DIRECTIONS, type Direction, type Screen } from "./directions";
import { Feed } from "./feed";
import { Lock, Places, Search, SketchPad, TypeSpecimen, YearBook } from "./screens";
import { Shell } from "./shell";

const DRAFT = "The heron was back on the weir, standing like a question nobody had asked. #walk";

/** One screen of one direction. */
export function ScreenView({
  direction: id,
  screen,
}: {
  direction: Direction["id"];
  screen: Screen;
}) {
  const direction = DIRECTIONS[id];
  const night = screen === "night";
  return (
    <Shell direction={direction} night={night} bare={screen === "lock"}>
      {(screen === "feed" || night) && <Feed direction={direction} night={night} />}
      {screen === "compose" && <Feed direction={direction} draft={DRAFT} />}
      {screen === "year" && <YearStart direction={direction} />}
      {screen === "sketch" && <SketchPad direction={direction} />}
      {screen === "search" && <Search direction={direction} />}
      {screen === "places" && <Places direction={direction} />}
      {screen === "almanac" && <YearBook direction={direction} />}
      {screen === "lock" && <Lock direction={direction} />}
      {screen === "type" && <TypeSpecimen direction={direction} />}
    </Shell>
  );
}

/** The feed from the second day of this year, so that the year's title page is close. */
function YearStart({ direction }: { direction: Direction }) {
  return <Feed direction={direction} start={`${today().slice(0, 4)}-01-02`} />;
}
