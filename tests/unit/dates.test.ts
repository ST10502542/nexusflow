import { describe, expect, it } from "vitest";
import { addDays, dateIn, isValidTimeZone, monthKey, todayIn, weekBounds } from "@/server/domain/dates";

const NY = "America/New_York";
// Same predicate risk.ts will use: due date strictly before the workspace-local today.
const overdue = (due: string | null, now: string) => !!due && due < todayIn(NY, new Date(now));

describe("dates", () => {
  it("a task due today is not overdue until the workspace day ends (NY midnight)", () => {
    expect(overdue("2026-06-15", "2026-06-16T03:59:00Z")).toBe(false);
    expect(overdue("2026-06-15", "2026-06-16T04:01:00Z")).toBe(true);
  });

  it("no due date is never overdue", () => {
    expect(overdue(null, "2030-01-01T00:00:00Z")).toBe(false);
  });

  it("todayIn / dateIn use the timezone's calendar day", () => {
    expect(todayIn("UTC", new Date("2026-06-16T03:59:00Z"))).toBe("2026-06-16");
    expect(dateIn(NY, Date.parse("2026-06-16T03:59:00Z"))).toBe("2026-06-15");
  });

  it("dateIn is cheap per row (cached formatter), alternating zones stay correct", () => {
    const start = performance.now();
    for (let i = 0; i < 50_000; i++) dateIn(NY, i * 1e6); // uncached formatters took ~3.5s here
    expect(performance.now() - start).toBeLessThan(1500);
    expect(dateIn(NY, Date.parse("2026-06-16T03:59:00Z"))).toBe("2026-06-15");
    expect(dateIn("UTC", Date.parse("2026-06-16T03:59:00Z"))).toBe("2026-06-16");
    expect(() => todayIn("Mars/Olympus")).toThrow();
  });

  it("weekBounds runs Monday to Sunday", () => {
    expect(weekBounds("2026-06-17")).toEqual({ start: "2026-06-15", end: "2026-06-21" }); // Wed
    expect(weekBounds("2026-06-15").start).toBe("2026-06-15"); // Mon
    expect(weekBounds("2026-06-21")).toEqual({ start: "2026-06-15", end: "2026-06-21" }); // Sun
  });

  it("addDays crosses month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("monthKey and isValidTimeZone", () => {
    expect(monthKey("2026-06-15")).toBe("2026-06");
    expect(isValidTimeZone(NY)).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});
