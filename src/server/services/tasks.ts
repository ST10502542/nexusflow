// Tasks and the kanban board. Service pattern: ctx first, tenant(ctx), sync transaction, logActivity/notify inside it.
import { and, asc, eq, getTableColumns, max, ne } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "@/server/context";
import { attachment, member, project, task, TASK_PRIORITIES, TASK_STATUSES, user } from "@/server/db/schema";
import { tenant, type Tenant } from "@/server/db/tenant";
import { todayIn } from "@/server/domain/dates";
import { isTaskOverdue } from "@/server/domain/risk";
import { conflict, forbidden, notFound, validation } from "@/server/errors";
import { can } from "@/server/rbac";
import { removeStored } from "@/server/storage";
import { countByTask as attachmentCounts, listAttachments } from "./attachments";
import { countByTask as commentCounts, listComments } from "./comments";
import { logActivity } from "./activity";
import { notify } from "./notifications";
import { getProject } from "./projects";

type Status = (typeof TASK_STATUSES)[number];

const blankable = <S extends z.ZodType>(s: S) =>
  z
    .union([z.literal(""), z.null(), s])
    .optional()
    .transform((v) => (v === "" || v === null ? undefined : (v as z.output<S> | undefined)));

const title = z.string().trim().min(1, "Title is required").max(200);
const description = z.string().max(5000);

export const createTaskSchema = z.object({
  projectId: z.string(),
  title,
  description: blankable(description),
  assigneeId: blankable(z.string()),
  priority: z.enum(TASK_PRIORITIES).optional(),
  dueDate: blankable(z.iso.date()),
});
export type CreateTaskInput = z.input<typeof createTaskSchema>;

// Update: an absent key means "leave as is"; "" / null clear description, assignee and due date.
const clearable = <S extends z.ZodType>(s: S) => z.union([z.literal(""), z.null(), s]).optional();
export const updateTaskSchema = z.object({
  taskId: z.string(),
  version: z.coerce.number().int().min(1),
  title: title.optional(),
  description: clearable(description),
  assigneeId: clearable(z.string()),
  priority: z.enum(TASK_PRIORITIES).optional(),
  dueDate: clearable(z.iso.date()),
  status: z.enum(TASK_STATUSES).optional(),
});
export type UpdateTaskInput = z.input<typeof updateTaskSchema>;

export const moveTaskSchema = z.object({
  taskId: z.string(),
  toStatus: z.enum(TASK_STATUSES),
  toIndex: z.coerce.number().int().min(0),
});

function parse<S extends z.ZodType>(schema: S, input: z.input<S>): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw validation(z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

function checkAssignee(t: Tenant, userId?: string | null) {
  if (!userId) return;
  try {
    t.assertMember(userId);
  } catch {
    throw validation({ assigneeId: ["Must be a workspace member"] }, "Must be a workspace member");
  }
}

/** completedAt is set on entering done and cleared on leaving it (same rule for move and edit). */
const completedAtFor = (from: Status, to: Status, now: Date) => (from === to ? {} : { completedAt: to === "done" ? now : null });

const nextPosition = (t: Tenant, projectId: string, status: Status) =>
  (t.select({ m: max(task.position) }, task, eq(task.projectId, projectId), eq(task.status, status)).get()?.m ?? -1) + 1;

function assigned(t: Tenant, ctx: Ctx, row: { id: string; title: string; projectId: string }, assigneeId: string) {
  logActivity(t, ctx, { action: "task.assigned", itemType: "task", itemId: row.id, itemName: row.title, projectId: row.projectId, meta: { assigneeId } });
  notify(t, ctx, { recipientId: assigneeId, type: "task_assigned", text: `You were assigned to "${row.title}"`, href: `/tasks/${row.id}` });
}

export function createTask(ctx: Ctx, input: CreateTaskInput) {
  const p = parse(createTaskSchema, input);
  return tenant(ctx).transaction((t) => {
    t.get(project, p.projectId);
    checkAssignee(t, p.assigneeId);
    const row = t.insert(task, {
      projectId: p.projectId,
      title: p.title,
      description: p.description ?? null,
      status: "todo",
      position: nextPosition(t, p.projectId, "todo"),
      priority: p.priority ?? "medium",
      assigneeId: p.assigneeId ?? null,
      createdById: ctx.userId,
      dueDate: p.dueDate ?? null,
    });
    logActivity(t, ctx, { action: "task.created", itemType: "task", itemId: row.id, itemName: row.title, projectId: row.projectId });
    if (p.assigneeId) assigned(t, ctx, row, p.assigneeId);
    return { id: row.id };
  });
}

export function updateTask(ctx: Ctx, input: UpdateTaskInput, now = new Date()) {
  const p = parse(updateTaskSchema, input);
  return tenant(ctx).transaction((t) => {
    const before = t.get(task, p.taskId);
    if (before.version !== p.version) throw conflict(STALE);
    const assigneeId = p.assigneeId === undefined ? before.assigneeId : p.assigneeId || null;
    if (assigneeId !== before.assigneeId) checkAssignee(t, assigneeId);
    const status = p.status ?? before.status;
    const values = {
      title: p.title ?? before.title,
      description: p.description === undefined ? before.description : p.description || null,
      assigneeId,
      priority: p.priority ?? before.priority,
      dueDate: p.dueDate === undefined ? before.dueDate : p.dueDate || null,
      status,
      ...(status !== before.status && { position: nextPosition(t, before.projectId, status) }),
      ...completedAtFor(before.status, status, now),
      version: before.version + 1,
      updatedAt: now,
    };
    // The version is also in the WHERE: a concurrent writer that slipped in makes this match 0 rows.
    try {
      t.update(task, before.id, values, eq(task.version, p.version));
    } catch {
      throw conflict(STALE);
    }
    const log = { itemType: "task", itemId: before.id, itemName: values.title, projectId: before.projectId } as const;
    if (status !== before.status) logActivity(t, ctx, { ...log, action: "task.moved", meta: { from: before.status, to: status } });
    if (assigneeId && assigneeId !== before.assigneeId) assigned(t, ctx, { id: before.id, title: values.title, projectId: before.projectId }, assigneeId);
    return { version: values.version };
  });
}
const STALE = "This task was changed by someone else, refresh to see the latest";

/** Last valid move wins (no version check); positions of both columns are rewritten 0..n-1. */
export function moveTask(ctx: Ctx, input: z.input<typeof moveTaskSchema>, now = new Date()) {
  const p = parse(moveTaskSchema, input);
  return tenant(ctx).transaction((t) => {
    const before = t.get(task, p.taskId);
    const column = (status: Status) =>
      t
        .select({ id: task.id }, task, eq(task.projectId, before.projectId), eq(task.status, status), ne(task.id, before.id))
        .orderBy(asc(task.position), asc(task.createdAt))
        .all()
        .map((r) => r.id);
    const target = column(p.toStatus);
    target.splice(Math.min(p.toIndex, target.length), 0, before.id);
    const rewrite = (ids: string[], status: Status) =>
      ids.forEach((id, position) => t.updateWhere(task, id === before.id ? { position, status } : { position }, eq(task.id, id)));
    if (before.status !== p.toStatus) rewrite(column(before.status), before.status);
    rewrite(target, p.toStatus);
    const version = before.version + 1;
    t.update(task, before.id, { version, updatedAt: now, ...completedAtFor(before.status, p.toStatus, now) });
    if (before.status !== p.toStatus) {
      logActivity(t, ctx, {
        action: "task.moved",
        itemType: "task",
        itemId: before.id,
        itemName: before.title,
        projectId: before.projectId,
        meta: { from: before.status, to: p.toStatus },
      });
    }
    return { version };
  });
}

/** Creator, or anyone with task.deleteAny. Comments/attachments cascade by FK; files are unlinked after commit. */
export function deleteTask(ctx: Ctx, input: { taskId: string }) {
  const files = tenant(ctx).transaction((t) => {
    const row = t.get(task, input.taskId);
    if (row.createdById !== ctx.userId && !can(ctx.role, "task.deleteAny")) throw forbidden();
    const names = t.select({ n: attachment.storedName }, attachment, eq(attachment.taskId, row.id)).all().map((a) => a.n);
    t.remove(task, row.id);
    logActivity(t, ctx, { action: "task.deleted", itemType: "task", itemId: row.id, itemName: row.title, projectId: row.projectId });
    return names;
  });
  removeStored(files);
}

type Counts = { comments: number; attachments: number };
const card = (r: typeof task.$inferSelect & { assigneeName: string | null }, today: string, c: Counts) => ({
  id: r.id,
  title: r.title,
  assignee: r.assigneeId ? { id: r.assigneeId, name: r.assigneeName ?? "" } : null,
  priority: r.priority,
  dueDate: r.dueDate,
  overdue: isTaskOverdue(r, today),
  commentCount: c.comments,
  attachmentCount: c.attachments,
  version: r.version,
});
export type TaskCard = ReturnType<typeof card>;

const withAssignee = (t: Tenant, ...conds: Parameters<Tenant["select"]>[2][]) =>
  t
    .select({ ...getTableColumns(task), assigneeName: user.name }, task, ...conds)
    .leftJoin(user, eq(user.id, task.assigneeId));

export function getBoard(ctx: Ctx, projectId: string, now = new Date()) {
  const t = tenant(ctx);
  const proj = getProject(ctx, projectId, now); // NOT_FOUND for unknown / foreign ids
  const today = todayIn(ctx.timezone, now);
  const columns = Object.fromEntries(TASK_STATUSES.map((s) => [s, [] as TaskCard[]])) as Record<Status, TaskCard[]>;
  const rows = withAssignee(t, eq(task.projectId, projectId)).orderBy(asc(task.position), asc(task.createdAt)).all();
  const ids = rows.map((r) => r.id);
  const cc = commentCounts(t, ids);
  const ac = attachmentCounts(t, ids);
  for (const r of rows) {
    columns[r.status].push(card(r, today, { comments: cc.get(r.id) ?? 0, attachments: ac.get(r.id) ?? 0 }));
  }
  return { project: proj, columns, members: workspaceMembers(t) };
}

const workspaceMembers = (t: Tenant) =>
  t
    .select({ userId: user.id, name: user.name }, member)
    .innerJoin(user, eq(user.id, member.userId))
    .orderBy(asc(user.name))
    .all();

export function getTask(ctx: Ctx, id: string, now = new Date()) {
  const t = tenant(ctx);
  const r = withAssignee(t, eq(task.id, id)).get();
  if (!r) throw notFound();
  const proj = t.get(project, r.projectId);
  const comments = listComments(t, ctx, r.id);
  const attachments = listAttachments(t, ctx, r.id);
  return {
    ...card(r, todayIn(ctx.timezone, now), { comments: comments.length, attachments: attachments.length }),
    description: r.description,
    status: r.status,
    projectId: proj.id,
    projectName: proj.name,
    createdById: r.createdById,
    completedAt: r.completedAt,
    canDelete: r.createdById === ctx.userId || can(ctx.role, "task.deleteAny"),
    members: workspaceMembers(t),
    comments,
    attachments,
  };
}

/** Open tasks assigned to the caller: overdue first, then due date ascending (no date last), then title. */
export function myTasks(ctx: Ctx, now = new Date()) {
  const t = tenant(ctx);
  const today = todayIn(ctx.timezone, now);
  return t
    .select({ ...getTableColumns(task), projectName: project.name }, task, eq(task.assigneeId, ctx.userId), ne(task.status, "done"))
    .innerJoin(project, and(eq(project.id, task.projectId), eq(project.workspaceId, task.workspaceId)))
    .all()
    .map((r) => ({ ...r, overdue: isTaskOverdue(r, today) }))
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") ||
        a.title.localeCompare(b.title),
    );
}
