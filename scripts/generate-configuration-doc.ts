// Writes docs/configuration.md from the list of configuration variables: `pnpm docs:config`.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { renderConfigurationDoc } from "../packages/shared/src/configuration.ts";

const file = path.resolve(import.meta.dirname, "../docs/configuration.md");
writeFileSync(file, renderConfigurationDoc());
console.info(`Wrote ${path.relative(process.cwd(), file)}.`);
