"use client";

import { today } from "@/lib/demo/archive";
import { type Screen } from "./look";
import { Feed } from "./feed";
import { Lock, Places, Search, SketchPad, TypeSpecimen, YearBook } from "./screens";
import { Shell } from "./shell";

const DRAFT = "The heron was back on the weir, standing like a question nobody had asked. #walk";

/** One screen of the design, on the demo archive. */
export function ScreenView({ screen }: { screen: Screen }) {
  const night = screen === "night";
  return (
    <Shell night={night} bare={screen === "lock"}>
      {(screen === "feed" || night) && <Feed night={night} />}
      {screen === "compose" && <Feed draft={DRAFT} />}
      {screen === "year" && <YearStart />}
      {screen === "sketch" && <SketchPad />}
      {screen === "search" && <Search />}
      {screen === "places" && <Places />}
      {screen === "almanac" && <YearBook />}
      {screen === "lock" && <Lock />}
      {screen === "type" && <TypeSpecimen />}
    </Shell>
  );
}

/** The feed from the second day of this year, so that the year's title page is close. */
function YearStart() {
  return <Feed start={`${today().slice(0, 4)}-01-02`} />;
}
