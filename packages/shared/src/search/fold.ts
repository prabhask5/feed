// The words of a text, as search sees them (spec 11): lower-cased, without their accents,
// split wherever there is something that is neither a letter nor a digit. There is no
// stemming: "walk" does not find "walked" except as its beginning. The same rule, with the
// same character classes, is the SQL function `fd_tokens`; a parity test holds the two
// together on one set of fixtures.

/** Letters that do not come apart into a letter and a mark, and what search reads them as. */
const SPECIAL: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  þ: "th",
  ı: "i",
};
const MARKS = /\p{M}/gu;

/** One character as search reads it: lower-cased, its accents gone. May be more than one letter, or none. */
function foldChar(char: string): string {
  const lower = char.toLowerCase();
  return SPECIAL[lower] ?? lower.normalize("NFD").replace(MARKS, "");
}

/** A text as search reads it. */
export function fold(text: string): string {
  let folded = "";
  for (const char of text) folded += foldChar(char);
  return folded;
}

/**
 * What a word is not made of: control characters and white space, ASCII punctuation but
 * `_`, the signs of Latin-1 (¡ to ¿), and the general and CJK punctuation blocks.
 */
const NOT_WORD =
  String.raw`\u0000-\u002f\u003a-\u0040\u005b-\u005e` +
  "`" +
  String.raw`\u007b-\u00bf\u2000-\u206f\u3000-\u303f`;
const WORD = new RegExp(`[^${NOT_WORD}]+`, "gu");
const IS_WORD = new RegExp(`^[^${NOT_WORD}]$`, "u");

/** A word longer than this is cut to it: nobody searches for the rest, and it bounds the index. */
export const MAX_TOKEN = 64;

/** The words of a text, in order, each as search reads it. */
export function tokens(text: string): string[] {
  return (fold(text).match(WORD) ?? []).map((word) => word.slice(0, MAX_TOKEN));
}

export interface TokenSpan {
  token: string;
  /** Where the word is in the text as written: from `start` up to, not including, `end`. */
  start: number;
  end: number;
}

/** The words of a text with where each is in the text as written, for marking what matched. */
export function tokenSpans(text: string): TokenSpan[] {
  const spans: TokenSpan[] = [];
  let open: TokenSpan | undefined;
  let at = 0;
  for (const char of text) {
    const folded = foldChar(char);
    // A character is part of a word when what it folds to is; a mark standing alone joins the word it is in.
    const word = folded === "" ? open !== undefined : [...folded].every((c) => IS_WORD.test(c));
    if (word) {
      open ??= { token: "", start: at, end: at };
      open.token += folded;
      open.end = at + char.length;
    } else if (open) {
      spans.push(open);
      open = undefined;
    }
    at += char.length;
  }
  if (open) spans.push(open);
  for (const span of spans) span.token = span.token.slice(0, MAX_TOKEN);
  return spans;
}
