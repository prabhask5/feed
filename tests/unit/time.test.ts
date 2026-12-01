import { describe, expect, it } from "vitest";
import { dateOfDay, dayNumber, localDate, momentAt } from "@feed/shared/time";

describe("calendar dates and time zones", () => {
  it("converts between dates and day numbers", () => {
    expect(dayNumber("1970-01-01")).toBe(0);
    expect(dateOfDay(dayNumber("2024-02-29"))).toBe("2024-02-29");
    expect(dayNumber("2024-03-01") - dayNumber("2024-02-28")).toBe(2);
  });

  it("finds the moment of a wall time in a zone", () => {
    expect(momentAt("2026-01-15", 9 * 60, "Asia/Tokyo")).toBe(Date.UTC(2026, 0, 15, 0, 0));
    expect(momentAt("2026-07-01", 12 * 60, "Europe/London")).toBe(Date.UTC(2026, 6, 1, 11, 0));
    expect(momentAt("2026-01-01", 12 * 60, "Europe/London")).toBe(Date.UTC(2026, 0, 1, 12, 0));
  });

  it("keeps a wall time that a clock change skips on its own date", () => {
    // 02:30 on 8 March 2026 does not exist in Los Angeles.
    const moment = momentAt("2026-03-08", 150, "America/Los_Angeles");
    expect(localDate(moment, "America/Los_Angeles")).toBe("2026-03-08");
  });

  it("gives a thought the day of its own zone", () => {
    const lateInTokyo = Date.UTC(2026, 4, 3, 14, 50);
    expect(localDate(lateInTokyo, "Asia/Tokyo")).toBe("2026-05-03");
    expect(localDate(lateInTokyo, "America/New_York")).toBe("2026-05-03");
    expect(localDate(Date.UTC(2026, 4, 3, 15, 10), "Asia/Tokyo")).toBe("2026-05-04");
  });
});
