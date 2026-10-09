import { desc, eq, getTableColumns, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "@/server/context";
import { customer, deal, project } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { pipelineCents, wonCents } from "@/server/domain/metrics";
import { validation } from "@/server/errors";
import { assertCan } from "@/server/rbac";
import { logActivity } from "./activity";
import { blankable } from "./projects";

export const customerSchema = z.object({
  name: z.string().trim().min(1, "Company name is required").max(200),
  contactName: blankable(z.string().trim().max(200)),
  contactEmail: blankable(z.email("Enter a valid email address").max(254)),
  phone: blankable(z.string().trim().max(50)),
  notes: blankable(z.string().max(5000)),
});
export type CustomerInput = z.input<typeof customerSchema>;

function parse(input: CustomerInput) {
  const r = customerSchema.safeParse(input);
  if (!r.success) throw validation(z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

const columns = (c: z.output<typeof customerSchema>) => ({
  name: c.name,
  contactName: c.contactName ?? null,
  contactEmail: c.contactEmail ?? null,
  phone: c.phone ?? null,
  notes: c.notes ?? null,
});

export function createCustomer(ctx: Ctx, input: CustomerInput) {
  assertCan(ctx, "crm.write");
  const c = parse(input);
  return tenant(ctx).transaction((t) => {
    const row = t.insert(customer, columns(c));
    logActivity(t, ctx, { action: "customer.created", itemType: "customer", itemId: row.id, itemName: row.name });
    return { id: row.id };
  });
}

/** Full replace of the editable fields (absent optional field = cleared). */
export function updateCustomer(ctx: Ctx, input: CustomerInput & { customerId: string }) {
  assertCan(ctx, "crm.write");
  const c = parse(input);
  tenant(ctx).update(customer, input.customerId, { ...columns(c), updatedAt: new Date() });
}

/** Deals cascade by FK; linked projects keep existing with customerId set null by FK. */
export function deleteCustomer(ctx: Ctx, input: { customerId: string }) {
  assertCan(ctx, "crm.write");
  tenant(ctx).remove(customer, input.customerId);
}

/** id + name for selects (project form). Any member may read. */
export function listCustomerOptions(ctx: Ctx) {
  return tenant(ctx).select({ id: customer.id, name: customer.name }, customer).orderBy(sql`lower(${customer.name})`).all();
}

export function listCustomers(ctx: Ctx, f: { q?: string } = {}) {
  const t = tenant(ctx);
  const q = f.q?.trim().toLowerCase();
  // SQLite lower() is ASCII-only, so the search folds case in JS (Unicode-aware).
  // shortcut: filters after loading every customer row, fine at SMB scale; add a name_lower column + index if lists grow large.
  const rows = t
    .select({ id: customer.id, name: customer.name, contactName: customer.contactName }, customer)
    .orderBy(sql`lower(${customer.name})`)
    .all()
    .filter((c) => !q || c.name.toLowerCase().includes(q));
  const deals = Map.groupBy(t.select({ customerId: deal.customerId, valueCents: deal.valueCents, stage: deal.stage, closeDate: deal.closeDate }, deal).all(), (d) => d.customerId);
  const projects = Map.groupBy(t.select({ customerId: project.customerId }, project).all(), (p) => p.customerId);
  return rows.map((c) => ({
    ...c,
    wonCents: wonCents(deals.get(c.id) ?? []),
    pipelineCents: pipelineCents(deals.get(c.id) ?? []),
    projectCount: projects.get(c.id)?.length ?? 0,
  }));
}

export function getCustomer(ctx: Ctx, id: string) {
  const t = tenant(ctx);
  const c = t.get(customer, id);
  // Both reads are scoped by workspaceId on the base table; there is no join to pin.
  const deals = t.select(getTableColumns(deal), deal, eq(deal.customerId, id)).orderBy(desc(deal.createdAt), sql`rowid desc`).all();
  const projects = t.select({ id: project.id, name: project.name, status: project.status }, project, eq(project.customerId, id)).orderBy(sql`lower(${project.name})`).all();
  return { ...c, deals, projects, wonCents: wonCents(deals), pipelineCents: pipelineCents(deals) };
}
