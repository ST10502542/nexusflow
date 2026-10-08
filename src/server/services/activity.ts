import { desc, eq, sql } from "drizzle-orm";
import type { Ctx } from "@/server/context";
import { activity } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";

type T = ReturnType<typeof tenant>;
type ItemType = (typeof activity.$inferInsert)["itemType"];
export const PAGE_SIZE = 25;

/** Append-only: this module deliberately exports no update or delete. Call inside the mutation's transaction. */
export function logActivity(
  t: T,
  ctx: Pick<Ctx, "userId" | "userName">,
  e: { action: string; itemType: ItemType; itemId: string; itemName: string; projectId?: string; meta?: object },
) {
  t.insert(activity, {
    actorId: ctx.userId,
    actorName: ctx.userName,
    action: e.action,
    itemType: e.itemType,
    itemId: e.itemId,
    itemName: e.itemName,
    projectId: e.projectId ?? null,
    meta: e.meta ? JSON.stringify(e.meta) : null,
  });
}

export function list(
  ctx: Ctx,
  f: { itemType?: ItemType; actorId?: string; projectId?: string; page?: number } = {},
) {
  const t = tenant(ctx);
  const page = Math.min(Math.max(1, Math.floor(f.page ?? 1)), 100_000) || 1; // huge/NaN page would overflow OFFSET
  const rows = t.db
    .select()
    .from(activity)
    .where(
      t.where(
        activity,
        f.itemType ? eq(activity.itemType, f.itemType) : undefined,
        f.actorId ? eq(activity.actorId, f.actorId) : undefined,
        f.projectId ? eq(activity.projectId, f.projectId) : undefined,
      ),
    )
    .orderBy(desc(activity.createdAt), sql`rowid desc`)
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE)
    .all();
  return { items: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE, page };
}
