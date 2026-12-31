// Generates an invented archive and prints what is in it: `pnpm dev:seed`.
//
//   pnpm dev:seed                              the demo archive, ending today
//   pnpm dev:seed --archive small              the small archive the e2e tests use
//   pnpm dev:seed --years 40 --per-day 6       any size
//   pnpm dev:seed --end 2030-01-01 --out a.json   a fixed last day, written as JSON
//   pnpm dev:seed --into http://localhost:3000    into the Feed that runs there, on the local stack:
//                                                 sets it up, with the passcode 314159, and fills it.
//                                                 It ends on 30 December 2026 unless --end says when
//
// The same words give the same thoughts, each time; filled in twice, they are there once.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { archive, generateArchive, type ArchiveName } from "@feed/shared/seed";
import { fill } from "./fill.ts";

const { values } = parseArgs({
  options: {
    archive: { type: "string", default: "demo" },
    end: { type: "string" },
    years: { type: "string" },
    "per-day": { type: "string" },
    seed: { type: "string" },
    out: { type: "string" },
    into: { type: "string" },
  },
});

if (values.archive !== "small" && values.archive !== "demo") {
  throw new Error(`Unknown archive "${values.archive}". Use small or demo.`);
}
// What goes into a Feed is the same on every day it is done; what is only looked at ends today.
const end = values.end ?? (values.into ? "2026-12-30" : new Date().toISOString().slice(0, 10));
const preset = archive(values.archive satisfies ArchiveName, end);
const spec = {
  ...preset,
  years: values.years ? Number(values.years) : preset.years,
  perDay: values["per-day"] ? Number(values["per-day"]) : preset.perDay,
  seed: values.seed ? Number(values.seed) : preset.seed,
};

const thoughts = generateArchive(spec);
const zones = new Set(thoughts.map((t) => t.tz));
const places = new Set(thoughts.map((t) => t.place).filter(Boolean));
console.info(
  [
    `${thoughts.length} thoughts over ${spec.years} years, ending ${spec.end} (seed ${spec.seed})`,
    `${new Set(thoughts.map((t) => t.localDate)).size} days with a thought`,
    `${zones.size} time zones, ${places.size} places`,
    `${thoughts.filter((t) => t.replyTo).length} replies, ${thoughts.filter((t) => t.pinned).length} pinned`,
  ].join("\n"),
);
if (values.out) {
  writeFileSync(values.out, JSON.stringify(thoughts));
  console.info(`Written to ${values.out}.`);
}
if (values.into) await fill(values.into, thoughts);
