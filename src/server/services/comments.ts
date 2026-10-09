import { asc, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "@/server/context";
import { comment, task, user } from "@/server/db/schema";
import { tenant, type Tenant } from "@/server/db/tenant";
import { forbidden, validation } from "@/server/errors";
import { can } from "@/server/rbac";
import { logActivity } from "./activity";
import { notify } from "./notifications";

const body = z.string().trim().min(1, "Comment can't be empty").max(5000, "Comment is too long (max 5000 characters)");
export const addCommentSchema = z.object({ taskId: z.string(), body });
export const editCommentSchema = z.object({ commentId: z.string(), body });

function parseBody(schema: z.ZodType<{ body: string }>, input: unknown) {
  const r = schema.safeParse(input);
  if (!r.success) throw validation(z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data.body;
}

export function addComment(ctx: Ctx, input: z.input<typeof addCommentSchema>) {
  const text = parseBody(addCommentSchema, input);
  return tenant(ctx).transaction((t) => {
    const tk = t.get(task, input.taskId);
    const row = t.insert(comment, { taskId: tk.id, authorId: ctx.userId, body: text });
    logActivity(t, ctx, { action: "comment.added", itemType: "comment", itemId: row.id, itemName: tk.title, projectId: tk.projectId });
    for (const recipientId of new Set([tk.assigneeId, tk.createdById])) {
      if (recipientId) notify(t, ctx, { recipientId, type: "task_comment", text: `${ctx.userName} commented on "${tk.title}"`, href: `/tasks/${tk.id}` });
    }
    return { id: row.id };
  });
}

export function editComment(ctx: Ctx, input: z.input<typeof editCommentSchema>, now = new Date()) {
  const text = parseBody(editCommentSchema, input);
  tenant(ctx).transaction((t) => {
    const row = t.get(comment, input.commentId);
    if (row.authorId !== ctx.userId) throw forbidden();
    t.update(comment, row.id, { body: text, editedAt: now });
  });
}

export function deleteComment(ctx: Ctx, input: { commentId: string }) {
  tenant(ctx).transaction((t) => {
    const row = t.get(comment, input.commentId);
    if (row.authorId !== ctx.userId && !can(ctx.role, "comment.deleteAny")) throw forbidden();
    t.remove(comment, row.id);
  });
}

/** Oldest first. The task must already have been fetched through the tenant (caller's job). */
export function listComments(t: Tenant, ctx: Ctx, taskId: string) {
  return t
    .select(
      { id: comment.id, body: comment.body, authorId: comment.authorId, authorName: user.name, createdAt: comment.createdAt, editedAt: comment.editedAt },
      comment,
      eq(comment.taskId, taskId),
    )
    .innerJoin(user, eq(user.id, comment.authorId))
    .orderBy(asc(comment.createdAt), asc(comment.id))
    .all()
    .map((c) => ({ ...c, canEdit: c.authorId === ctx.userId, canDelete: c.authorId === ctx.userId || can(ctx.role, "comment.deleteAny") }));
}

export function countByTask(t: Tenant, taskIds: string[]) {
  if (!taskIds.length) return new Map<string, number>();
  const rows = t.select({ taskId: comment.taskId, n: count() }, comment, inArray(comment.taskId, taskIds)).groupBy(comment.taskId).all();
  return new Map(rows.map((r) => [r.taskId, r.n]));
}
