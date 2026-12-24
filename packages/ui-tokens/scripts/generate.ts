// Writes css/papers.css from papers.json: `pnpm tokens`.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { renderPapers } from "../src/papers.ts";

const file = path.resolve(import.meta.dirname, "../css/papers.css");
writeFileSync(file, renderPapers());
console.info(`Wrote ${path.relative(process.cwd(), file)}.`);
