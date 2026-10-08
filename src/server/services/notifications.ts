import { count, desc, eq, isNull, sql } from "drizzle-orm";
import type { Ctx } from "@/server/context";
import { notification } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";

type T = ReturnType<typeof tenant>;
type Type = (typeof notification.$inferInsert)["type"];

/** No-op for your own actions (AC-S11-1). Call inside the mutation's transaction. */
export function notify(t: T, ctx: Pick<Ctx, "userId">, n: { recipientId: string; type: Type; text: string; href: string }) {
  if (n.recipientId === ctx.userId) return;
  t.insert(notification, { ...n, actorId: ctx.userId });
}

const mine = (ctx: Ctx) => eq(notification.recipientId, ctx.userId);

/** Newest 20 for the caller only (workspace + recipient scoped). */
export function list(ctx: Ctx) {
  const t = tenant(ctx);
  const items = t.db
    .select()
    .from(notification)
    .where(t.where(notification, mine(ctx)))
    .orderBy(desc(notification.createdAt), sql`rowid desc`)
    .limit(20)
    .all();
  const unreadCount = t.db
    .select({ n: count() })
    .from(notification)
    .where(t.where(notification, mine(ctx), isNull(notification.readAt)))
    .get()!.n;
  return {
    unreadCount,
    items: items.map((n) => ({
      id: n.id,
      type: n.type,
      text: n.text,
      href: n.href,
      read: n.readAt !== null,
      createdAt: n.createdAt.getTime(),
    })),
  };
}

export function markRead(ctx: Ctx, notificationId: string, now = new Date()) {
  tenant(ctx).update(notification, notificationId, { readAt: now }, mine(ctx)); // someone else's id -> NOT_FOUND
}

export function markAllRead(ctx: Ctx, now = new Date()) {
  const t = tenant(ctx);
  t.db
    .update(notification)
    .set({ readAt: now })
    .where(t.where(notification, mine(ctx), isNull(notification.readAt)))
    .run();
}
