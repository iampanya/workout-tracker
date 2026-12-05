import { describe, it, expect } from "vitest";
import {
  formatSessionDate,
  formatShortDate,
  formatRelativeDate,
  formatMonthHeading,
  formatAxisDate,
} from "./dates";

describe("formatSessionDate", () => {
  it("formats an ISO date without timezone shift", () => {
    expect(formatSessionDate("2026-08-11", "en")).toBe("Aug 11, 2026");
    expect(formatSessionDate("2026-01-01", "en")).toBe("Jan 1, 2026");
  });

  it("uses the Buddhist Era in Thai", () => {
    expect(formatSessionDate("2026-08-11", "th")).toBe("11 ส.ค. 2569");
    expect(formatSessionDate("2026-01-01", "th")).toBe("1 ม.ค. 2569");
  });

  it("returns the input unchanged when it isn't a parseable date", () => {
    expect(formatSessionDate("not-a-date", "en")).toBe("not-a-date");
  });
});

describe("formatShortDate", () => {
  it("formats a date-only string with its weekday", () => {
    expect(formatShortDate("2026-09-23", "en")).toBe("Wed, Sep 23");
    expect(formatShortDate("2026-09-23", "th")).toBe("พ. 23 ก.ย.");
  });

  it("returns unparseable input unchanged", () => {
    expect(formatShortDate("nope", "en")).toBe("nope");
  });
});

describe("formatRelativeDate", () => {
  const labels = { today: "Today", yesterday: "Yesterday" };

  it("uses the given labels for the two most recent days", () => {
    expect(formatRelativeDate("2026-09-26", "2026-09-26", "en", labels)).toBe("Today");
    expect(formatRelativeDate("2026-09-25", "2026-09-26", "en", labels)).toBe("Yesterday");
    expect(
      formatRelativeDate("2026-09-26", "2026-09-26", "th", { today: "วันนี้", yesterday: "เมื่อวาน" })
    ).toBe("วันนี้");
  });

  it("handles a month boundary for Yesterday", () => {
    expect(formatRelativeDate("2026-08-31", "2026-09-01", "en", labels)).toBe("Yesterday");
  });

  it("uses the short form within the year and the full form across years", () => {
    expect(formatRelativeDate("2026-09-20", "2026-09-26", "en", labels)).toBe("Sun, Sep 20");
    expect(formatRelativeDate("2025-12-30", "2026-01-02", "en", labels)).toBe("Dec 30, 2025");
    expect(formatRelativeDate("2025-12-30", "2026-01-02", "th", labels)).toBe("30 ธ.ค. 2568");
  });
});

describe("formatMonthHeading", () => {
  it("names the month and year", () => {
    expect(formatMonthHeading("2026-09-23", "en")).toBe("September 2026");
    expect(formatMonthHeading("2026-09-23", "th")).toBe("กันยายน 2569");
  });
});

describe("formatAxisDate", () => {
  it("is month/day in English and day/month in Thai", () => {
    expect(formatAxisDate("2026-09-23", "en")).toBe("9/23");
    expect(formatAxisDate("2026-09-23", "th")).toBe("23/9");
  });
});
