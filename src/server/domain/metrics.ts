// Pure revenue/pipeline math over in-memory deal rows; reused by customers, the dashboard and the assistant.
// shortcut: aggregates computed in JS over the workspace's rows, fine for SMB-size data; move to SQL GROUP BY if a workspace exceeds ~10k rows.
import { monthKey } from "./dates";

export type DealLite = { customerId?: string; valueCents: number; stage: string; closeDate: string | null };

export const PIPELINE_STAGES = ["lead", "qualified", "proposal"] as const;
export const MAX_DEAL_CENTS = 100_000_000_000; // $1,000,000,000

/** "12.5" -> 1250. String math only, so no float rounding. Caller has already validated the format. */
export function dollarsToCents(value: string): number {
  const [whole, frac = ""] = value.trim().split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

const sum = (deals: DealLite[]) => deals.reduce((n, d) => n + d.valueCents, 0);

/** Total of Won deals (any close date). */
export const wonCents = (deals: DealLite[]) => sum(deals.filter((d) => d.stage === "won"));

/** Total of open deals: Lead + Qualified + Proposal. Lost and Won are excluded. */
export const pipelineCents = (deals: DealLite[]) => sum(deals.filter((d) => (PIPELINE_STAGES as readonly string[]).includes(d.stage)));

/** Won revenue by close month (a Won deal with no close date has no month and is skipped; a future date counts in its own month). */
export function wonCentsInMonth(deals: DealLite[], month: string) {
  return sum(deals.filter((d) => d.stage === "won" && d.closeDate !== null && monthKey(d.closeDate) === month));
}

/** `YYYY-MM` shifted by n months (negative = back). */
export function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** today is the workspace-local YYYY-MM-DD. series = 12 months ending at the current month. */
export function revenueSummary(deals: DealLite[], today: string) {
  const current = monthKey(today);
  const thisMonthCents = wonCentsInMonth(deals, current);
  const lastMonthCents = wonCentsInMonth(deals, addMonths(current, -1));
  return {
    thisMonthCents,
    lastMonthCents,
    changePct: lastMonthCents === 0 ? null : round1(((thisMonthCents - lastMonthCents) / lastMonthCents) * 100),
    series: Array.from({ length: 12 }, (_, i) => {
      const month = addMonths(current, i - 11);
      return { month, cents: wonCentsInMonth(deals, month) };
    }),
    pipelineCents: pipelineCents(deals),
  };
}

/** Top customers by Won revenue; customers with no Won revenue are excluded. Ties break by name. */
export function topCustomers(customers: { id: string; name: string }[], deals: (DealLite & { customerId: string })[], n = 5) {
  const byCustomer = Map.groupBy(deals, (d) => d.customerId);
  return customers
    .map((c) => ({ id: c.id, name: c.name, wonCents: wonCents(byCustomer.get(c.id) ?? []) }))
    .filter((c) => c.wonCents > 0)
    .sort((a, b) => b.wonCents - a.wonCents || a.name.localeCompare(b.name))
    .slice(0, n);
}
