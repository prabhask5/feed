// One step of setting up gives way to the next. Not a movement of the stage's own: only that page has
// it, and the blank page has no room to carry it.
import { ink } from "./drawing.ts";
import { move, TIMES } from "./motion.ts";
import type { Stage } from "./stage.ts";

/** What is done goes up and away, and the next sheet follows it. */
export async function follow(stage: Stage, name: string): Promise<void> {
  const old = stage.view(stage.current);
  const sheet = stage.view(name);
  if (old === sheet) return;
  sheet.hidden = false;
  ink(sheet);
  old.style.zIndex = "1";
  await Promise.all([
    move(old, [{ transform: "none" }, { transform: "translateY(-104%)" }], TIMES.follows, "inOut"),
    move(sheet, [{ transform: "translateY(60px)" }, { transform: "none" }], TIMES.follows, "inOut"),
  ]);
  stage.show(name);
}
