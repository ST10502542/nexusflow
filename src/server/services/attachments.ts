import { asc, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "@/server/context";
import { attachment, task, user } from "@/server/db/schema";
import { tenant, type Tenant } from "@/server/db/tenant";
import { forbidden, notFound, validation } from "@/server/errors";
import { can } from "@/server/rbac";
import { allowedMime, extensionOf, MAX_BYTES, newStoredName, removeStored, safeDisplayName, UPLOAD_ERROR, writeStored } from "@/server/storage";
import { logActivity } from "./activity";

export const deleteAttachmentSchema = z.object({ attachmentId: z.string() });

type UploadFile = { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

const isForeignKey = (e: unknown) => (e as { code?: string })?.code === "SQLITE_CONSTRAINT_FOREIGNKEY";

/** NOT_FOUND for unknown / foreign tasks. The upload route calls this before reading the body; addAttachment re-checks. */
export const assertTaskInWorkspace = (ctx: Ctx, taskId: string) => void tenant(ctx).get(task, taskId);

/** Validates, writes under a generated name, then inserts (file is unlinked if the insert fails). */
export async function addAttachment(ctx: Ctx, taskId: string, file: UploadFile) {
  const tk = tenant(ctx).get(task, taskId); // before any bytes are read
  const mime = allowedMime(file.name, file.type);
  if (!mime || file.size > MAX_BYTES) throw validation({ file: [UPLOAD_ERROR] }, UPLOAD_ERROR);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw validation({ file: [UPLOAD_ERROR] }, UPLOAD_ERROR);
  const storedName = newStoredName(extensionOf(file.name));
  writeStored(storedName, bytes);
  try {
    const name = safeDisplayName(file.name);
    return tenant(ctx).transaction((t) => {
      const row = t.insert(attachment, { taskId: tk.id, uploaderId: ctx.userId, originalName: name, storedName, mimeType: mime, sizeBytes: bytes.length });
      logActivity(t, ctx, { action: "attachment.added", itemType: "attachment", itemId: row.id, itemName: name, projectId: tk.projectId });
      return { id: row.id, name, sizeBytes: bytes.length };
    });
  } catch (e) {
    removeStored([storedName]);
    throw isForeignKey(e) ? notFound() : e; // the task was deleted between the check and the insert
  }
}

export function deleteAttachment(ctx: Ctx, input: z.input<typeof deleteAttachmentSchema>) {
  const storedName = tenant(ctx).transaction((t) => {
    const row = t.get(attachment, input.attachmentId);
    if (row.uploaderId !== ctx.userId && !can(ctx.role, "attachment.deleteAny")) throw forbidden();
    t.remove(attachment, row.id);
    return row.storedName;
  });
  removeStored([storedName]);
}

/** Download lookup: NOT_FOUND for other workspaces. */
export const getAttachment = (ctx: Ctx, id: string) => tenant(ctx).get(attachment, id);

export function listAttachments(t: Tenant, ctx: Ctx, taskId: string) {
  return t
    .select(
      {
        id: attachment.id,
        name: attachment.originalName,
        sizeBytes: attachment.sizeBytes,
        mimeType: attachment.mimeType,
        uploaderId: attachment.uploaderId,
        uploaderName: user.name,
        createdAt: attachment.createdAt,
      },
      attachment,
      eq(attachment.taskId, taskId),
    )
    .innerJoin(user, eq(user.id, attachment.uploaderId))
    .orderBy(asc(attachment.createdAt), asc(attachment.id))
    .all()
    .map((a) => ({ ...a, canDelete: a.uploaderId === ctx.userId || can(ctx.role, "attachment.deleteAny") }));
}

export function countByTask(t: Tenant, taskIds: string[]) {
  if (!taskIds.length) return new Map<string, number>();
  const rows = t.select({ taskId: attachment.taskId, n: count() }, attachment, inArray(attachment.taskId, taskIds)).groupBy(attachment.taskId).all();
  return new Map(rows.map((r) => [r.taskId, r.n]));
}
