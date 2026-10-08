import { index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { ROLES } from "@/server/rbac";
import { user } from "./auth-schema";

export * from "./auth-schema";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const workspace = sqliteTable("workspace", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  timezone: text("timezone").notNull().default("UTC"),
  createdAt: createdAt(),
});

export const member = sqliteTable(
  "member",
  {
    id: id(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // unique: one workspace per user (story Q2)
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("member_workspace_idx").on(t.workspaceId)],
);

const wsId = () =>
  text("workspace_id")
    .notNull()
    .references(() => workspace.id, { onDelete: "cascade" });
const ms = (name: string) => integer(name, { mode: "timestamp_ms" });

export const invite = sqliteTable("invite", {
  id: id(),
  workspaceId: wsId(),
  tokenHash: text("token_hash").notNull().unique(), // sha256 hex; the raw token is never stored
  role: text("role", { enum: ["admin", "manager", "member"] }).notNull(),
  createdById: text("created_by_id").notNull(),
  createdAt: createdAt(),
  expiresAt: ms("expires_at").notNull(),
  usedAt: ms("used_at"),
  usedByUserId: text("used_by_user_id"),
  revokedAt: ms("revoked_at"),
});

export const team = sqliteTable(
  "team",
  {
    id: id(),
    workspaceId: wsId(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(), // lowercased trimmed name: case-insensitive uniqueness
    createdAt: createdAt(),
  },
  (t) => [unique("team_workspace_name_key").on(t.workspaceId, t.nameKey)],
);

export const teamMember = sqliteTable(
  "team_member",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: wsId(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] })],
);

export const NOTIFICATION_TYPES = ["task_assigned", "task_comment", "role_changed"] as const;
export const notification = sqliteTable(
  "notification",
  {
    id: id(),
    workspaceId: wsId(),
    recipientId: text("recipient_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    type: text("type", { enum: NOTIFICATION_TYPES }).notNull(),
    text: text("text").notNull(),
    href: text("href").notNull(),
    readAt: ms("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notification_recipient_idx").on(t.recipientId, t.readAt)],
);

export const ACTIVITY_ITEM_TYPES = ["project", "task", "comment", "attachment", "customer", "deal", "member"] as const;
export const activity = sqliteTable(
  "activity",
  {
    id: id(),
    workspaceId: wsId(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(), // snapshots so entries survive deletes
    action: text("action").notNull(),
    itemType: text("item_type", { enum: ACTIVITY_ITEM_TYPES }).notNull(),
    itemId: text("item_id").notNull(),
    itemName: text("item_name").notNull(),
    projectId: text("project_id"), // deliberately no FK
    meta: text("meta"), // json text
    createdAt: createdAt(),
  },
  (t) => [index("activity_ws_created_idx").on(t.workspaceId, t.createdAt), index("activity_project_idx").on(t.projectId)],
);

/** Every table carrying workspaceId. Later slices append theirs. */
export const TENANT_TABLES = [member, invite, team, teamMember, notification, activity] as const;
