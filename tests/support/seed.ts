// Generates an invented archive and prints what is in it: `pnpm dev:seed`.
//
//   pnpm dev:seed                              the demo archive, ending today
//   pnpm dev:seed --archive small              the small archive the e2e tests use
//   pnpm dev:seed --years 40 --per-day 6       any size
//   pnpm dev:seed --end 2030-01-01 --out a.json   a fixed last day, written as JSON
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { archive, generateArchive, type ArchiveName } from "@feed/shared/seed";

const { values } = parseArgs({
  options: {
    archive: { type: "string", default: "demo" },
    end: { type: "string", default: new Date().toISOString().slice(0, 10) },
    years: { type: "string" },
    "per-day": { type: "string" },
    seed: { type: "string" },
    out: { type: "string" },
  },
});

if (values.archive !== "small" && values.archive !== "demo") {
  throw new Error(`Unknown archive "${values.archive}". Use small or demo.`);
}
const preset = archive(values.archive satisfies ArchiveName, values.end);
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
