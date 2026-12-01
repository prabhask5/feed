// Prints what `pnpm test:perf` measured against budgets.json: `pnpm perf` runs both.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const file = resolve(root, "tests/test-results/perf.json");
if (!existsSync(file)) {
  console.error("Nothing measured yet. Run `pnpm test:perf`.");
  process.exit(1);
}
const measured = JSON.parse(readFileSync(file, "utf8"));
const budgets = JSON.parse(readFileSync(resolve(root, "budgets.json"), "utf8"));
const limits = {
  ...budgets.timing,
  ...budgets.frames,
  ...budgets.memory,
  scrollLayoutShift: budgets.layout.cls,
};

console.info(`${"Measure".padEnd(26)} ${"Measured".padStart(10)} ${"Budget".padStart(8)}`);
let over = false;
for (const [name, value] of Object.entries(measured)) {
  // What the harness did not measure itself is not held to a budget here.
  const limit = name in measured ? limits[name] : undefined;
  const ok = limit === undefined || value <= limit;
  if (!ok) over = true;
  console.info(
    `${name.padEnd(26)} ${String(value).padStart(10)} ${String(limit ?? "").padStart(8)}  ${limit === undefined ? "" : ok ? "ok" : "OVER"}`,
  );
}
process.exit(over ? 1 : 0);
