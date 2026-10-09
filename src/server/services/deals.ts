import { z } from "zod";
import type { Ctx } from "@/server/context";
import { customer, deal, DEAL_STAGES } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { todayIn } from "@/server/domain/dates";
import { dollarsToCents, MAX_DEAL_CENTS } from "@/server/domain/metrics";
import { validation } from "@/server/errors";
import { assertCan } from "@/server/rbac";
import { logActivity } from "./activity";
import { blankable } from "./projects";

export const dealSchema = z.object({
  customerId: z.string().min(1),
  title: z.string().trim().min(1, "Deal title is required").max(200),
  value: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, "Enter a value of 0 or more")
    .refine((v) => dollarsToCents(v) <= MAX_DEAL_CENTS, "Value can't be more than 1,000,000,000"),
  stage: z.enum(DEAL_STAGES).optional(),
  closeDate: blankable(z.iso.date()),
});
export type DealInput = z.input<typeof dealSchema>;

function parse(input: DealInput) {
  const r = dealSchema.safeParse(input);
  if (!r.success) throw validation(z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

const closed = (stage: string) => stage === "won" || stage === "lost";

export function createDeal(ctx: Ctx, input: DealInput, now = new Date()) {
  assertCan(ctx, "crm.write");
  const d = parse(input);
  const stage = d.stage ?? "lead";
  return tenant(ctx).transaction((t) => {
    t.get(customer, d.customerId); // foreign id proven to be in this workspace
    const row = t.insert(deal, {
      customerId: d.customerId,
      title: d.title,
      valueCents: dollarsToCents(d.value),
      stage,
      closeDate: d.closeDate ?? (closed(stage) ? todayIn(ctx.timezone, now) : null),
    });
    logActivity(t, ctx, { action: "deal.created", itemType: "deal", itemId: row.id, itemName: row.title });
    return { id: row.id };
  });
}

/** Full replace; an absent stage keeps the current one. A won/lost deal with a blank close date gets today. Returns the previous customerId (for cache revalidation). */
export function updateDeal(ctx: Ctx, input: DealInput & { dealId: string }, now = new Date()) {
  assertCan(ctx, "crm.write");
  const d = parse(input);
  return tenant(ctx).transaction((t) => {
    const before = t.get(deal, input.dealId);
    t.get(customer, d.customerId);
    const stage = d.stage ?? before.stage;
    t.update(deal, before.id, {
      customerId: d.customerId,
      title: d.title,
      valueCents: dollarsToCents(d.value),
      stage,
      closeDate: d.closeDate ?? (closed(stage) ? todayIn(ctx.timezone, now) : null),
      updatedAt: new Date(),
    });
    if (stage !== before.stage) {
      logActivity(t, ctx, { action: "deal.stage_changed", itemType: "deal", itemId: before.id, itemName: d.title, meta: { from: before.stage, to: stage } });
    }
    return { previousCustomerId: before.customerId };
  });
}

/** Returns the deleted deal's customerId (server-trusted, for cache revalidation). */
export function deleteDeal(ctx: Ctx, input: { dealId: string }) {
  assertCan(ctx, "crm.write");
  return { customerId: tenant(ctx).remove(deal, input.dealId).customerId };
}
