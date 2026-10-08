// Pre-tenant identity lookups (before a ctx exists). Lives in db/** so raw db access stays contained.
import { eq } from "drizzle-orm";
import { db } from "./index";
import { member, session, user, workspace } from "./schema";

export const findUserByEmail = (email: string) =>
  db.select().from(user).where(eq(user.email, email.toLowerCase())).get();

export const deleteUser = (userId: string) => db.delete(user).where(eq(user.id, userId)).run();

export const deleteSessions = (userId: string) => db.delete(session).where(eq(session.userId, userId)).run();

export const findMembership = (userId: string) =>
  db
    .select({
      role: member.role,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      timezone: workspace.timezone,
    })
    .from(member)
    .innerJoin(workspace, eq(workspace.id, member.workspaceId))
    .where(eq(member.userId, userId))
    .get();
