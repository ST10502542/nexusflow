/* eslint-disable @typescript-eslint/no-explicit-any -- generic drizzle table plumbing */
import { and, eq, type SQL } from "drizzle-orm";
import type { AnySQLiteTable } from "drizzle-orm/sqlite-core";
import { notFound, validation } from "@/server/errors";
import { db, type Db } from "./index";
import { member } from "./schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbLike = Db | Tx;
export type TenantTable = AnySQLiteTable & { workspaceId: any; id: any };
/** Tables with workspaceId but no id (join tables like team_member): where() only. */
type Scoped = AnySQLiteTable & { workspaceId: any };
type Row<T extends TenantTable> = T["$inferSelect"];
type NewRow<T extends TenantTable> = Omit<T["$inferInsert"], "workspaceId"> & { workspaceId?: string };

/** The only sanctioned path to tenant data. Pass `tx` to run inside db.transaction (synchronous). */
export function tenant(ctx: { workspaceId: string }, tx?: Tx) {
  const d = (tx ?? db) as Db;
  const ws = ctx.workspaceId;

  const where = (table: Scoped, ...conds: (SQL | undefined)[]) =>
    and(eq(table.workspaceId, ws), ...conds);

  return {
    db: d,
    where,
    get<T extends TenantTable>(table: T, id: string): Row<T> {
      const row = (d as any).select().from(table).where(where(table, eq(table.id, id))).get();
      if (!row) throw notFound();
      return row;
    },
    list<T extends TenantTable>(table: T, ...conds: (SQL | undefined)[]): Row<T>[] {
      return (d as any).select().from(table).where(where(table, ...conds)).all();
    },
    insert<T extends TenantTable>(table: T, values: NewRow<T>): Row<T> {
      return (d as any)
        .insert(table)
        .values({ ...values, workspaceId: ws })
        .returning()
        .get();
    },
    update<T extends TenantTable>(
      table: T,
      id: string,
      values: Partial<T["$inferInsert"]>,
      ...conds: (SQL | undefined)[]
    ): Row<T> {
      const { workspaceId: _ignored, ...safe } = values as Record<string, unknown>;
      void _ignored;
      const rows = (d as any)
        .update(table)
        .set(safe)
        .where(where(table, eq(table.id, id), ...conds))
        .returning()
        .all();
      if (rows.length === 0) throw notFound();
      return rows[0];
    },
    remove<T extends TenantTable>(table: T, id: string, ...conds: (SQL | undefined)[]): Row<T> {
      const rows = (d as any)
        .delete(table)
        .where(where(table, eq(table.id, id), ...conds))
        .returning()
        .all();
      if (rows.length === 0) throw notFound();
      return rows[0];
    },
    assertMember(userId: string) {
      const row = d
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.workspaceId, ws), eq(member.userId, userId)))
        .get();
      if (!row) throw validation({ userId: ["Must be a workspace member"] }, "Must be a workspace member");
    },
  };
}
