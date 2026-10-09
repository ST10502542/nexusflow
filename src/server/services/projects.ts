// Service pattern: ctx first, tenant(ctx), assertCan, a synchronous transaction plus logActivity.
import { and, eq, getTableColumns, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "@/server/context";
import { attachment, customer, project, PROJECT_STATUSES, task, team, user } from "@/server/db/schema";
import { tenant, type Tenant } from "@/server/db/tenant";
import { projectHealth } from "@/server/domain/risk";
import { todayIn } from "@/server/domain/dates";
import { notFound, validation } from "@/server/errors";
import { assertCan } from "@/server/rbac";
import { removeStored } from "@/server/storage";
import { logActivity } from "./activity";

// Blank selects arrive as "" (FormData) or null (JSON): both mean "not set".
export const blankable = <S extends z.ZodType>(s: S) =>
  z
    .union([z.literal(""), z.null(), s])
    .optional()
    .transform((v) => (v === "" || v === null ? undefined : (v as z.output<S> | undefined)));

export const projectFields = z.object({
  name: z.string().trim().min(1, "Project name is required").max(200),
  description: blankable(z.string().max(5000)),
  teamId: blankable(z.string()),
  leadId: blankable(z.string()),
  customerId: blankable(z.string()),
  startDate: blankable(z.iso.date()),
  dueDate: blankable(z.iso.date()),
  status: z.enum(PROJECT_STATUSES).optional(),
});
export const projectSchema = projectFields.refine((p) => !p.startDate || !p.dueDate || p.dueDate >= p.startDate, {
  message: "Due date can't be before the start date",
  path: ["dueDate"],
});
export type ProjectInput = z.input<typeof projectSchema>;

function parse(input: ProjectInput) {
  const r = projectSchema.safeParse(input);
  if (!r.success) throw validation(z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

/** Every foreign id from input is proven to belong to this workspace before it is written. */
function checkRefs(t: Tenant, p: { teamId?: string; leadId?: string; customerId?: string }) {
  if (p.teamId) t.get(team, p.teamId);
  if (p.customerId) t.get(customer, p.customerId);
  if (p.leadId) {
    try {
      t.assertMember(p.leadId);
    } catch {
      throw validation({ leadId: ["Must be a workspace member"] }, "Must be a workspace member");
    }
  }
}

export function createProject(ctx: Ctx, input: ProjectInput) {
  assertCan(ctx, "project.write");
  const p = parse(input);
  return tenant(ctx).transaction((t) => {
    checkRefs(t, p);
    const row = t.insert(project, {
      name: p.name,
      description: p.description ?? null,
      teamId: p.teamId ?? null,
      leadId: p.leadId ?? null,
      customerId: p.customerId ?? null,
      startDate: p.startDate ?? null,
      dueDate: p.dueDate ?? null,
      status: p.status ?? "planning",
      createdById: ctx.userId,
    });
    logActivity(t, ctx, { action: "project.created", itemType: "project", itemId: row.id, itemName: row.name, projectId: row.id });
    return { id: row.id };
  });
}

/** Full replace of the editable fields (absent optional field = cleared); an absent status keeps the current one. */
export function updateProject(ctx: Ctx, input: ProjectInput & { projectId: string }) {
  assertCan(ctx, "project.write");
  const p = parse(input);
  tenant(ctx).transaction((t) => {
    const before = t.get(project, input.projectId);
    checkRefs(t, p);
    const next = {
      name: p.name,
      description: p.description ?? null,
      teamId: p.teamId ?? null,
      leadId: p.leadId ?? null,
      customerId: p.customerId ?? null,
      startDate: p.startDate ?? null,
      dueDate: p.dueDate ?? null,
      status: p.status ?? before.status,
    };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== before[k]);
    if (!changed.length) return;
    t.update(project, before.id, { ...next, updatedAt: new Date() });
    const log = { itemType: "project", itemId: before.id, itemName: next.name, projectId: before.id } as const;
    const fields = changed.filter((k) => k !== "status");
    if (fields.length) logActivity(t, ctx, { ...log, action: "project.updated", meta: { fields } });
    if (changed.includes("status")) {
      logActivity(t, ctx, { ...log, action: "project.status_changed", meta: { from: before.status, to: next.status } });
    }
  });
}

/** Tasks, comments and attachment rows cascade through FKs; files are unlinked after commit. Activity rows stay. */
export function deleteProject(ctx: Ctx, input: { projectId: string }) {
  assertCan(ctx, "project.write");
  const files = tenant(ctx).transaction((t) => {
    t.get(project, input.projectId); // NOT_FOUND before collecting anything
    const names = t
      .select({ n: attachment.storedName }, attachment)
      .innerJoin(task, and(eq(task.id, attachment.taskId), eq(task.workspaceId, attachment.workspaceId), eq(task.projectId, input.projectId)))
      .all()
      .map((a) => a.n);
    const row = t.remove(project, input.projectId);
    logActivity(t, ctx, { action: "project.deleted", itemType: "project", itemId: row.id, itemName: row.name, projectId: row.id });
    return names;
  });
  removeStored(files);
}

const view = (
  r: typeof project.$inferSelect & { teamName: string | null; leadName: string | null; customerName: string | null },
  tasks: { status: string; dueDate: string | null; assigneeId: string | null }[],
  today: string,
) => {
  const h = projectHealth(r, tasks, today);
  const { teamName, leadName, customerName, ...p } = r;
  return {
    ...p,
    team: r.teamId ? { id: r.teamId, name: teamName ?? "" } : null,
    lead: r.leadId ? { id: r.leadId, name: leadName ?? "" } : null,
    customer: r.customerId ? { id: r.customerId, name: customerName ?? "" } : null,
    taskCount: tasks.length,
    pctDone: h.pctDone,
    daysOverdue: h.daysOverdue,
    badge: h.overdue ? ("overdue" as const) : h.atRisk ? ("at_risk" as const) : null,
  };
};

const base = (t: Tenant, ...conds: Parameters<Tenant["select"]>[2][]) =>
  t
    .select(
      { ...getTableColumns(project), teamName: team.name, leadName: user.name, customerName: customer.name },
      project,
      ...conds,
    )
    // Joined tables are not auto-scoped: pin team/customer to the project's workspace so a bad ref can't leak a foreign name.
    .leftJoin(team, and(eq(team.id, project.teamId), eq(team.workspaceId, project.workspaceId)))
    .leftJoin(user, eq(user.id, project.leadId))
    .leftJoin(customer, and(eq(customer.id, project.customerId), eq(customer.workspaceId, project.workspaceId)));

const tasksOf = (t: Tenant, projectId?: string) =>
  t.select({ projectId: task.projectId, status: task.status, dueDate: task.dueDate, assigneeId: task.assigneeId }, task, projectId ? eq(task.projectId, projectId) : undefined).all();

export function listProjects(ctx: Ctx, f: { status?: (typeof PROJECT_STATUSES)[number]; teamId?: string } = {}, now = new Date()) {
  const t = tenant(ctx);
  const today = todayIn(ctx.timezone, now);
  const byProject = Map.groupBy(tasksOf(t), (x) => x.projectId);
  return base(t, f.status ? eq(project.status, f.status) : undefined, f.teamId ? eq(project.teamId, f.teamId) : undefined)
    .orderBy(sql`lower(${project.name})`, project.name)
    .all()
    .map((r) => view(r, byProject.get(r.id) ?? [], today));
}

export function getProject(ctx: Ctx, id: string, now = new Date()) {
  const t = tenant(ctx);
  const r = base(t, eq(project.id, id)).get();
  if (!r) throw notFound();
  return view(r, tasksOf(t, id), todayIn(ctx.timezone, now));
}
