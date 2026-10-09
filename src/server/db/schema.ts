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

const updatedAt = () =>
  ms("updated_at")
    .notNull()
    .$defaultFn(() => new Date());
const dateCol = (name: string) => text(name); // date-only YYYY-MM-DD

export const customer = sqliteTable(
  "customer",
  {
    id: id(),
    workspaceId: wsId(),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    phone: text("phone"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("customer_workspace_idx").on(t.workspaceId)],
);

export const DEAL_STAGES = ["lead", "qualified", "proposal", "won", "lost"] as const;
export const deal = sqliteTable(
  "deal",
  {
    id: id(),
    workspaceId: wsId(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    valueCents: integer("value_cents").notNull(), // integer cents, 0..100_000_000_000 (validated in the service)
    stage: text("stage", { enum: DEAL_STAGES }).notNull().default("lead"),
    closeDate: dateCol("close_date"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("deal_workspace_stage_idx").on(t.workspaceId, t.stage), index("deal_customer_idx").on(t.customerId)],
);

export const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed"] as const;
export const project = sqliteTable(
  "project",
  {
    id: id(),
    workspaceId: wsId(),
    name: text("name").notNull(),
    description: text("description"),
    teamId: text("team_id").references(() => team.id, { onDelete: "set null" }),
    leadId: text("lead_id").references(() => user.id, { onDelete: "set null" }),
    customerId: text("customer_id").references(() => customer.id, { onDelete: "set null" }),
    startDate: dateCol("start_date"),
    dueDate: dateCol("due_date"),
    status: text("status", { enum: PROJECT_STATUSES }).notNull().default("planning"),
    createdById: text("created_by_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("project_workspace_idx").on(t.workspaceId), index("project_team_idx").on(t.teamId)],
);

export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const task = sqliteTable(
  "task",
  {
    id: id(),
    workspaceId: wsId(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status", { enum: TASK_STATUSES }).notNull().default("todo"),
    position: integer("position").notNull(),
    priority: text("priority", { enum: TASK_PRIORITIES }).notNull().default("medium"),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id),
    dueDate: dateCol("due_date"),
    completedAt: ms("completed_at"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("task_project_status_pos_idx").on(t.projectId, t.status, t.position),
    index("task_ws_assignee_idx").on(t.workspaceId, t.assigneeId),
  ],
);

export const comment = sqliteTable(
  "comment",
  {
    id: id(),
    workspaceId: wsId(),
    taskId: text("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id),
    body: text("body").notNull(),
    editedAt: ms("edited_at"),
    createdAt: createdAt(),
  },
  (t) => [index("comment_task_idx").on(t.taskId)],
);

export const attachment = sqliteTable(
  "attachment",
  {
    id: id(),
    workspaceId: wsId(),
    taskId: text("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    uploaderId: text("uploader_id")
      .notNull()
      .references(() => user.id),
    originalName: text("original_name").notNull(),
    storedName: text("stored_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("attachment_task_idx").on(t.taskId)],
);

/** Every table carrying workspaceId. Later slices append theirs. */
export const TENANT_TABLES = [member, invite, team, teamMember, notification, activity, customer, deal, project, task, comment, attachment] as const;
