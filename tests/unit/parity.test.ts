// The TypeScript half of the parity between TypeScript and SQL (spec 04): tags, and the day
// and hour of a moment in a time zone. tests/db/parity.test.ts runs the same fixtures
// through Postgres.
import { describe, expect, it } from "vitest";
import { tagsOf } from "@feed/shared/tags";
import { localDate, localHour } from "@feed/shared/time";
import tags from "../fixtures/tags.json" with { type: "json" };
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
