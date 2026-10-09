import { describe, expect, it } from "vitest";
import { addMonths, dollarsToCents, pipelineCents, revenueSummary, topCustomers, wonCents, wonCentsInMonth } from "@/server/domain/metrics";

const d = (stage: string, valueCents: number, closeDate: string | null = null, customerId = "c1") => ({ customerId, stage, valueCents, closeDate });

describe("dollarsToCents", () => {
  it("converts without float error", () => {
    expect(dollarsToCents("0")).toBe(0);
    expect(dollarsToCents("12.5")).toBe(1250);
    expect(dollarsToCents("0.07")).toBe(7);
    expect(dollarsToCents("19.99")).toBe(1999);
    expect(dollarsToCents("1000000000")).toBe(100_000_000_000);
  });
});

describe("won and pipeline", () => {
  const deals = [d("lead", 100), d("qualified", 200), d("proposal", 400), d("won", 800, "2026-06-01"), d("lost", 1600, "2026-06-02")];
  it("pipeline is Lead + Qualified + Proposal only", () => expect(pipelineCents(deals)).toBe(700));
  it("won is Won only", () => expect(wonCents(deals)).toBe(800));
  it("empty gives 0, never NaN", () => {
    expect(wonCents([])).toBe(0);
    expect(pipelineCents([])).toBe(0);
  });
});

describe("revenueSummary", () => {
  const today = "2026-06-15";
  it("addMonths crosses year boundaries", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-06", -11)).toBe("2025-07");
    expect(addMonths("2025-12", 1)).toBe("2026-01");
  });
  it("this/last month, change %, 12-month series, pipeline", () => {
    const deals = [
      d("won", 30000, "2026-06-10"),
      d("won", 10000, "2026-06-30"),
      d("won", 20000, "2026-05-31"),
      d("won", 5000, "2025-07-01"),
      d("won", 9999, "2025-06-30"), // outside the 12-month window
      d("lost", 7000, "2026-06-10"),
      d("proposal", 1234),
    ];
    const r = revenueSummary(deals, today);
    expect(r.thisMonthCents).toBe(40000);
    expect(r.lastMonthCents).toBe(20000);
    expect(r.changePct).toBe(100);
    expect(r.pipelineCents).toBe(1234);
    expect(r.series).toHaveLength(12);
    expect(r.series[0]).toEqual({ month: "2025-07", cents: 5000 });
    expect(r.series[11]).toEqual({ month: "2026-06", cents: 40000 });
  });
  it("changePct is null when last month is 0 and rounds to one decimal", () => {
    expect(revenueSummary([d("won", 100, "2026-06-01")], today).changePct).toBeNull();
    expect(revenueSummary([d("won", 300, "2026-05-01"), d("won", 400, "2026-06-01")], today).changePct).toBe(33.3);
  });
  it("a future-dated Won deal counts in its own month, not this one", () => {
    const deals = [d("won", 500, "2026-09-01")];
    expect(wonCentsInMonth(deals, "2026-09")).toBe(500);
    expect(revenueSummary(deals, today).thisMonthCents).toBe(0);
  });
  it("empty workspace has no NaN", () => {
    const r = revenueSummary([], today);
    expect(r).toMatchObject({ thisMonthCents: 0, lastMonthCents: 0, changePct: null, pipelineCents: 0 });
    expect(r.series.every((s) => s.cents === 0)).toBe(true);
  });
});

describe("topCustomers", () => {
  it("ranks by won revenue, drops zero, limits to n, ties by name", () => {
    const customers = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase() }));
    const deals = [d("won", 100, "2026-06-01", "a"), d("won", 100, "2026-06-01", "b"), d("won", 500, "2026-06-01", "c"), d("lead", 900, null, "d")];
    expect(topCustomers(customers, deals, 2)).toEqual([
      { id: "c", name: "C", wonCents: 500 },
      { id: "a", name: "A", wonCents: 100 },
    ]);
    expect(topCustomers(customers, deals).map((c) => c.id)).toEqual(["c", "a", "b"]);
  });
});
