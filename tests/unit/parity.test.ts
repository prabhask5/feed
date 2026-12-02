// The TypeScript half of the parity between TypeScript and SQL (spec 04): tags, and the day
// and hour of a moment in a time zone. tests/db/parity.test.ts runs the same fixtures
// through Postgres.
import { describe, expect, it } from "vitest";
import { tokens, tokenSpans } from "@feed/shared/search/fold";
import { tagSpans, tagsOf } from "@feed/shared/tags";
import { localDate, localHour } from "@feed/shared/time";
import tags from "../fixtures/tags.json" with { type: "json" };
import words from "../fixtures/tokens.json" with { type: "json" };
import zones from "../fixtures/time-zones.json" with { type: "json" };

describe("tags", () => {
  it.each(tags)("$body", ({ body, tags: expected }) => {
    expect(tagsOf(body)).toEqual(expected);
  });
});

describe("the day and hour of a moment in its zone", () => {
  it.each(zones)("$note: $at in $tz", ({ at, tz, date, hour }) => {
    expect(localDate(Date.parse(at), tz)).toBe(date);
    expect(localHour(Date.parse(at), tz)).toBe(hour);
  });
});

describe("where the tags are", () => {
  it.each(tags)("$body", ({ body, tags: expected }) => {
    // Each span is a `#` and its tag, and together they are the tags, in order.
    const spans = tagSpans(body).map(([start, end]) => body.slice(start, end));
    for (const span of spans) expect(span).toMatch(/^#\S+$/);
    const seen: string[] = [];
    for (const span of spans) {
      const tag = span.slice(1).toLowerCase();
      if (!seen.includes(tag)) seen.push(tag);
    }
    expect(seen).toEqual(expected);
  });
});

describe("the words of a text", () => {
  it.each(words)("$body", ({ body, tokens: expected }) => {
    expect(tokens(body)).toEqual(expected);
    // Where each word is in the text as written reads back as the same word.
    const spans = tokenSpans(body);
    expect(spans.map((span) => span.token)).toEqual(expected);
    for (const span of spans)
      expect(tokens(body.slice(span.start, span.end)).join("")).toBe(span.token);
  });
});
