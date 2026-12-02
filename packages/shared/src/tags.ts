// Hashtags. A tag is `#` and up to 64 characters that are neither white space nor punctuation
// (underscore allowed), where the `#` opens the text or follows a space, a tab, a line break
// or an opening bracket or quotation mark. A `#` inside a URL or a word is not a tag.
// The same rule, with the same character classes, is the SQL function `fd_tags`; a parity
// test holds the two together on one set of fixtures.

/** What may come before the `#`, besides the start of the text. */
const BEFORE = String.raw`[ \t\n\r\u00a0(\[{"'\u201c\u2018]`;
/** What a tag is not made of: control characters and white space, ASCII punctuation but `_`, and the general and CJK punctuation blocks. */
const NOT_TAG =
  String.raw`\u0001-\u0020\u007f-\u00a0!-\/:-@\[-^` +
  "`" +
  String.raw`{-~\u2000-\u206f\u3000-\u303f`;
const TAG = new RegExp(`(?:^|${BEFORE})#([^${NOT_TAG}]{1,64})`, "gu");

/** The tags of a text: lower-cased, each once, in the order they first appear. */
export function tagsOf(body: string): string[] {
  const tags: string[] = [];
  for (const match of body.matchAll(TAG)) {
    const tag = (match[1] as string).toLowerCase();
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/**
 * Where the tags of a text are: the place of each `#tag`, from its `#` to its end. What
 * draws a thought marks these, and nothing else that happens to have a `#` in it.
 */
export function tagSpans(body: string): [start: number, end: number][] {
  const spans: [number, number][] = [];
  for (const match of body.matchAll(TAG)) {
    const end = match.index + match[0].length;
    spans.push([end - (match[1] as string).length - 1, end]);
  }
  return spans;
}
