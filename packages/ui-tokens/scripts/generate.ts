// Writes css/tokens.css and css/papers.css from their sources: `pnpm tokens`.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { renderTokens } from "../src/index.ts";
import { renderPapers } from "../src/papers.ts";

for (const [name, text] of [
  ["tokens", renderTokens()],
  ["papers", renderPapers()],
] as const) {
  const file = path.resolve(import.meta.dirname, `../css/${name}.css`);
  writeFileSync(file, text);
  console.info(`Wrote ${path.relative(process.cwd(), file)}.`);
}
