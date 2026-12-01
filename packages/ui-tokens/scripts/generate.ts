// Writes css/tokens.css from tokens.json: `pnpm tokens`.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { renderTokens } from "../src/index.ts";

const file = path.resolve(import.meta.dirname, "../css/tokens.css");
writeFileSync(file, renderTokens());
console.info(`Wrote ${path.relative(process.cwd(), file)}.`);
