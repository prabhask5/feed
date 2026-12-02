// What changed between two versions of a thought, word by word: what went, what came, and
// what stayed. For the revisions of a thought (spec 08), where words that went are struck
// through in pencil and words that came are in ink.

export interface DiffPiece {
  kind: "same" | "gone" | "new";
  text: string;
}

/** Words and the spaces between them, each a piece of its own, so that the text can be put back together. */
const pieces = (text: string) => text.match(/\s+|[^\s]+/g) ?? [];

/** The difference from `before` to `after`, as pieces in order. Runs of the same kind are joined. */
export function diffWords(before: string, after: string): DiffPiece[] {
  const [a, b] = [pieces(before), pieces(after)];
  // The longest run of pieces the two have in common, in order (a thought is short).
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] as number) + 1
          : Math.max(table[(i + 1) * width + j] as number, table[i * width + j + 1] as number);
    }
  }
  const out: DiffPiece[] = [];
  const push = (kind: DiffPiece["kind"], text: string) => {
    const last = out.at(-1);
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i] as string);
      i++;
      j++;
    } else if ((table[(i + 1) * width + j] as number) >= (table[i * width + j + 1] as number)) {
      push("gone", a[i++] as string);
    } else push("new", b[j++] as string);
  }
  while (i < a.length) push("gone", a[i++] as string);
  while (j < b.length) push("new", b[j++] as string);
  return out;
}
