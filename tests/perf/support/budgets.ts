// The budgets (budgets.json, spec 17), and where what was measured is written down: `pnpm perf`
// prints it beside them.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fromRoot } from "../../support/paths.ts";

export const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: Record<
    | "timeToCursorColdMs"
    | "timeToCursorWarmMs"
    | "thoughtDurableMs"
    | "nextPageMs"
    | "unlockVerifyMs"
    | "searchKeystrokeMs"
    | "firstSyncTodayMs"
    | "exportMs",
    number
  >;
  frames: Record<
    "scrollP95Ms" | "scrollMaxMs" | "movementP95Ms" | "blankFrames" | "longTaskMs",
    number
  >;
  memory: Record<"heapAfterTenYearsMb" | "soakGrowthMb", number>;
  layout: { cls: number };
};

export function measured(results: Record<string, number>): void {
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(path.dirname(file), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...results }, null, 2)}\n`);
}
