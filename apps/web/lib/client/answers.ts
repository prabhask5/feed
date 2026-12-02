// What a thought that answers an earlier one says it is answering (spec 13): the earlier
// thought's day and first words, on a line above it. Looked up once for each earlier thought
// and kept for as long as the page is open.
import { stampDate } from "@/lib/demo/words";
import { journal } from "./journal";

/** The beginning of a thought, short enough for one line. */
const firstWords = (text: string) => {
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
};
const lines = new Map<string, string>();

/** The line for a thought that answers `id`. An earlier thought that is gone is still said to have been one. */
export const answerLine = (id: string) => lines.get(id) ?? "an earlier thought";

export const lineOf = (row: { local_date: string; body: string }) =>
  `${stampDate(row.local_date)} — ${firstWords(row.body) || "a sketch"}`;

/** Reads the earlier thoughts that are not known yet. */
export async function learnAnswers(ids: readonly (string | null)[]): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null && !lines.has(id)))];
  if (wanted.length === 0) return;
  for (const row of await (await journal()).many(wanted)) lines.set(row.id, lineOf(row));
}

/** An earlier thought the page already has in hand. */
export function noteAnswer(row: { id: string; local_date: string; body: string }): void {
  lines.set(row.id, lineOf(row));
}
