import { describe, expect, it } from "bun:test";
import { formatDateTime, formatDate } from "../src/utils/format";

describe("formatDateTime", () => {
  it("returns empty string for empty input", () => {
    expect(formatDateTime("")).toBe("");
  });

  it("returns original string for invalid dates", () => {
    expect(formatDateTime("not-a-date")).toBe("not-a-date");
  });

  it("formats date-only (midnight) without time", () => {
    const result = formatDateTime("2026-04-15T00:00:00.000Z", "UTC");
    expect(result).toBe("Apr 15");
  });

  it("formats 1pm as 'Apr 15 @ 1p'", () => {
    const result = formatDateTime("2026-04-15T13:00:00.000Z", "UTC");
    expect(result).toBe("Apr 15 @ 1p");
  });

  it("formats 2:15pm as 'Apr 15 @ 2:15p'", () => {
    const result = formatDateTime("2026-04-15T14:15:00.000Z", "UTC");
    expect(result).toBe("Apr 15 @ 2:15p");
  });

  it("formats 9am as 'Apr 15 @ 9a'", () => {
    const result = formatDateTime("2026-04-15T09:00:00.000Z", "UTC");
    expect(result).toBe("Apr 15 @ 9a");
  });

  it("formats 12pm (noon) as 'Apr 15 @ 12p'", () => {
    const result = formatDateTime("2026-04-15T12:00:00.000Z", "UTC");
    expect(result).toBe("Apr 15 @ 12p");
  });

  it("converts to the given timezone", () => {
    const result = formatDateTime("2026-04-15T17:00:00.000Z", "America/New_York");
    expect(result).toBe("Apr 15 @ 1p");
  });
});

describe("formatDate", () => {
  it("returns empty string for empty input", () => {
    expect(formatDate("")).toBe("");
  });

  it("formats YYYY-MM-DD to 'Apr 15'", () => {
    const result = formatDate("2026-04-15", "UTC");
    expect(result).toBe("Apr 15");
  });

  it("formats full ISO datetime showing only the date", () => {
    const result = formatDate("2026-04-15T14:00:00.000Z", "UTC");
    expect(result).toBe("Apr 15");
    expect(result).not.toContain("@");
  });
});
