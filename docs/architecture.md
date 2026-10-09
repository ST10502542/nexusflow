# NexusFlow Architecture

**Last Updated:** 2026-10-09

## Overview

NexusFlow is a Next.js 16 full-stack application with a lightweight, tenant-isolated backend. This document maps the codebase structure, design patterns, and data flow.

```
┌─────────────────────────────────────────────────────────────┐
│                    Next.js App Router                       │
│  (Server Components + Server Actions + Route Handlers)      │
└─────────────────────────────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                  Server Layer (src/server/**)               │
│  Context + Auth + RBAC + Services + Domain Logic           │
└─────────────────────────────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────┐
│   Tenant Isolation (src/server/db/tenant.ts)               │
│   Every query automatically scoped by workspaceId           │
└─────────────────────────────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  SQLite + Drizzle ORM (src/server/db/schema.ts)            │
│  Better Auth (user/session/account tables)                  │
└─────────────────────────────────────────────────────────────┘
```

## Module Layout

### Backend: `src/server/`

#### Database & Isolation
- **`db/index.ts`**: `createDb(url)` factory, `db` singleton, `runMigrations(db)`
- **`db/schema.ts`**: Drizzle tables (workspace, member, team, project, task, comment, attachment, customer, deal, notification, activity, etc.)
- **`db/tenant.ts`**: Core isolation helper `tenant(ctx)` that returns scoped wrappers:
  - `where(table, ...conds)` → auto-filters by workspaceId
  - `get(table, id)` → throws NOT_FOUND if not in workspace
  - `list(table, ...conds)` → scoped list
  - `insert/update/remove` → enforces workspaceId
  - `assertMember(userId)` → validates user membership
  - `select`, `insertMany`, `updateWhere`, `deleteWhere` → scoped query helpers (joins to other tenant tables must also filter by workspaceId)
  - `transaction(fn)` → synchronous better-sqlite3 transaction bound to a tenant
- **`db/auth-schema.ts`**: Better Auth tables (user, session, account, verification)
- **`db/identity.ts`**: Pre-tenant lookups (user by email, membership checks)

#### Auth & Context
- **`auth.ts`**: Better Auth config (email+password core, drizzle adapter, nextCookies plugin)
- **`context.ts`**: `Ctx = { userId, userName, workspaceId, workspaceName, role, timezone }`. `requireCtx()` wraps in React `cache()`, validates session and member row.
- **`errors.ts`**: `AppError` with codes (UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, VALIDATION, CONFLICT, RATE_LIMITED), plus factories `notFound()`, `forbidden()`, `conflict(msg)`, `validation(fieldErrors)`
- **`action.ts`**: `defineAction(schema, handler, { public? })` wraps server actions — parses zod input, calls handler, maps errors, never leaks stack traces to client

#### RBAC
- **`rbac.ts`**: Pure functions for role rules (owner/admin/manager/member):
  - `can(role, perm)` → checks 8 permissions (team.manage, project.write, task.deleteAny, crm.write, comment.deleteAny, attachment.deleteAny, invite.manage, member.manage)
  - `canInviteRole(actor, inviteRole)` → owner invites admin/manager/member; admin invites manager/member
  - `canChangeRole(actor, target, newRole)` → granular role mutation rules
  - `canRemove(actor, target)` → removal rules
  - `assertCan(ctx, perm)` → throws FORBIDDEN

#### Domain Logic
- **`domain/dates.ts`** (pure): `todayIn(tz, now?)` → YYYY-MM-DD in workspace timezone via `Intl.DateTimeFormat`, `dateIn(tz, ms)`, `addDays(date, n)`, `weekBounds(today)`, `monthKey(date)`
- **`domain/risk.ts`** (pure, single source of truth): `isTaskOverdue(task, today)`, `projectHealth(project, tasks, today)` → returns `{ overdue, atRisk, blocked, pctDone, daysOverdue, unassigned, topAssignee, etc. }`, `severity(h)` for sorting
- **`domain/metrics.ts`** (pure): Dashboard aggregations — revenue (this/last month, 12-month series, pipeline), tasks (open, overdue, completed7d), teams (completed30d, onTimeRate), customers (total, newThisMonth, top5), projects (byStatus, atRisk)

#### Services and actions
Business logic, RBAC checks and validation live in `src/server/services/` (every function takes `ctx` first). `src/server/actions/` holds thin `defineAction` wrappers that parse input, call one service function and revalidate paths.

Services (`src/server/services/`):
- **`account.ts`**: `signupWithWorkspace`
- **`activity.ts`**: `logActivity` (called inside mutations), `list` (paged)
- **`assistant.ts`**: `ask` (parse → scoped read-only queries → summarize → optional Ollama rewording)
- **`attachments.ts`**: `addAttachment`, `deleteAttachment`, `getAttachment`, `listAttachments`, `countByTask`, `assertTaskInWorkspace`
- **`comments.ts`**: `addComment`, `editComment`, `deleteComment`, `listComments`, `countByTask`
- **`customers.ts`**: `createCustomer`, `updateCustomer`, `deleteCustomer`, `listCustomers`, `getCustomer`, `listCustomerOptions`
- **`dashboard.ts`**: `getDashboard` (all six widgets in one read)
- **`deals.ts`**: `createDeal`, `updateDeal`, `deleteDeal`
- **`invites.ts`**: `createInvite`, `revokeInvite`, `listPending`, `getInviteState`, `acceptInvite`
- **`members.ts`**: `listEmployees`, `changeRole`, `removeMember`
- **`notifications.ts`**: `notify` (no-op for self), `list`, `markRead`, `markAllRead`
- **`projects.ts`**: `createProject`, `updateProject`, `deleteProject`, `listProjects`, `getProject`
- **`tasks.ts`**: `createTask`, `updateTask` (version-checked), `moveTask`, `deleteTask`, `getBoard`, `getTask`, `myTasks`
- **`teams.ts`**: `listTeams`, `createTeam`, `renameTeam`, `deleteTeam`, `setTeamMembers`

Actions (`src/server/actions/`): `auth.ts` (signUp, signIn, signOut, signInDemo, acceptInvite), `assistant.ts` (askAssistant), `attachments.ts`, `comments.ts`, `crm.ts` (customers + deals), `notifications.ts`, `projects.ts`, `tasks.ts`, `team.ts` (invites, roles, members, teams).

#### AI Assistant Pipeline
- **`assistant/types.ts`**: `AssistantAnswer` type (label, kind, interpretation, items, table, summary, suggestions)
- **`assistant/parse.ts`**: Deterministic parser matches teams, projects, customers, people from question. Returns intent or refusal/unsupported/not_found/ambiguous.
- **`assistant/run.ts`**: Executes vetted read-only queries (e.g., filter projects by team and overdue status)
- **`assistant/summarize.ts`**: Ranks results by severity, formats risk lines
- **`assistant/ollama.ts`**: Calls Ollama via fetch for rewording if `ASSISTANT_LLM=auto` and model configured; graceful fallback to rule-based

#### Storage
- **`storage.ts`**: `uploadDir()`, `ALLOWED` (ext → mime), `MAX_BYTES`, `safeDisplayName`, `storedPath` with containment check

#### Seed Data
- **`seed/constants.ts`**: `DEMO_SLUG`
- **`seed/data.ts`**: Public demo credentials, hand-written seeded content (PEOPLE, PROJECTS, TASKS, etc.), `mulberry32` PRNG for deterministic randomness
- **`seed/demo.ts`**: `seedDemo(db)` inserts all demo data with role-based fixtures

#### Environment
- **`env.ts`**: Zod-parsed `process.env` with safe defaults

### Frontend: `src/app/` & `src/components/`

#### Layout & Pages
- **`(app)/layout.tsx`**: `requirePageCtx()` enforces auth for all app routes; renders `<AppShell>`
- **`(auth)/login`**: Email/password + "Explore the demo" button with demo credentials card
- **`(auth)/signup`**: Name, email, password, company, hidden timezone input
- **`(auth)/invite/[token]`**: Three states (valid invite show form, invalid show error, signed in show sign out prompt)
- **`(app)/dashboard`**: 6 KPI cards (revenue, tasks, teams, customers, projects, activity) with skeleton loaders
- **`(app)/projects`**: List with filters (status, team), health badges, "New project" dialog
- **`(app)/projects/[projectId]`**: Kanban board (drag, keyboard) + edit/delete controls
- **`(app)/projects/[projectId]/activity`**: Project activity feed
- **`(app)/tasks/[taskId]`**: Full task view (edit form with version, comments, attachments, delete)
- **`(app)/my-tasks`**: Open tasks assigned to current user, overdue first
- **`(app)/customers`**: Searchable list, "New customer" dialog, won/pipeline totals
- **`(app)/customers/[customerId]`**: Customer details, deals table, linked projects
- **`(app)/team`**: Employees/Teams/Invites tabs, role-gated controls
- **`(app)/activity`**: Full activity log with filters, pagination
- **`(app)/assistant`**: Question input, 4 suggestion chips, answer card (interpretation, items, table, summary, suggestions)
- **`(app)/error.tsx`**: Error boundary with retry button
- **`(app)/not-found.tsx`**: 404 page with dashboard link

#### Components
- **`app/`**: `app-sidebar.tsx`, `app-header.tsx` (workspace name, notification bell, theme toggle, user menu), `theme-toggle.tsx`, `theme-provider.tsx`, `notification-bell.tsx` (client, 30s poll), `empty-state.tsx`, `confirm-dialog.tsx`, `user-avatar.tsx`, `ask-ai-button.tsx`, `logo.tsx`, `page-header.tsx`, `user-menu.tsx`
- **`board/`**: `kanban-board.tsx` (client, `DndContext` + Pointer/Keyboard sensors), `kanban-column.tsx`, `task-card.tsx` (priority, due date, overdue marker, counts, "Move to..." dropdown), `task-meta.tsx`, `new-task-dialog.tsx`
- **`tasks/`**: `comment-list.tsx` (plain text with `whitespace-pre-wrap`), `comment-form.tsx`, `attachment-list.tsx`, `attachment-upload.tsx` (client fetch POST), `task-form.tsx`
- **`dashboard/`**: `widgets.tsx` (KPI cards and charts), `charts.tsx` (Recharts wrappers), `status-meta.ts` (status badge styles)
- **`assistant/`**: `assistant-chat.tsx` (client, question input, answer display)
- **`forms/`**: `login-form.tsx`, `signup-form.tsx`, `accept-invite-form.tsx`, `form-field.tsx`, `select.tsx`, `native-select.tsx`
- **`projects/`**: `project-actions.tsx`, `project-badges.tsx`
- **`team/`**: `employees-table.tsx`, `invites-panel.tsx`, `teams-panel.tsx`
- **`crm/`**: `customer-actions.tsx`, `deal-actions.tsx`, `deal-stage.tsx`
- **`ui/`**: Copied shadcn components (alert-dialog, avatar, badge, button, card, chart, dialog, dropdown-menu, input, label, popover, progress, scroll-area, select, separator, sheet, sidebar, skeleton, sonner, table, tabs, textarea, tooltip)

#### Hooks
- **`use-mobile.ts`**: Responsive viewport detection
- **`use-run-action.ts`**: Server action state management and error handling

#### Styling
- **`src/app/globals.css`**: Tailwind directives, CSS variables for theming
- **`src/components/ui/`**: Copied shadcn components (button, card, input, select, dialog, etc.)
- **`src/lib/utils.ts`**: `cn()` utility (class merging)

### Testing: `tests/`

#### Unit Tests (`tests/unit/`)
- Fresh in-memory SQLite per test file
- `tests/setup.ts`: Sets `DATABASE_URL=:memory:`, runs migrations
- `tests/helpers.ts`: `makeWorkspace({ role?, tz? })`, `addMember(ws, role)`, `memberIdOf(ws, role)`
- Test files: `tenant.test.ts`, `tenant-guard.test.ts` (structural grep), `account.test.ts`, `rbac.test.ts`, `projects.test.ts`, `tasks.test.ts`, `comments.test.ts`, `attachments.test.ts`, `notifications.test.ts`, `activity.test.ts`, `crm.test.ts`, `assistant.test.ts`, `assistant-parse.test.ts`, `seed.test.ts`, `metrics.test.ts`, `dates.test.ts`, `risk.test.ts`, `invites.test.ts`, `members.test.ts`

#### E2E Tests (`tests/e2e/`)
- Playwright against a separate SQLite database on port 3100
- Test files: `auth.spec.ts` (signup, login, logout), `demo.spec.ts` (demo workspace), `board.spec.ts` (kanban drag/keyboard), `dashboard.spec.ts` (responsive, a11y), `assistant.spec.ts` (question query)

## Tenant Isolation & Guards

**Core Pattern:** `tenant(ctx)` in `src/server/db/tenant.ts` is the **only** sanctioned path to tenant data.

```typescript
// Inside a service:
const t = tenant(ctx);
const project = t.get(schema.project, projectId);  // throws NOT_FOUND if in another workspace
await t.update(schema.project, id, { name }, eq(schema.project.status, "active"));
```

**Guard Test:** `tests/unit/tenant-guard.test.ts` greps for raw db imports outside the allowed files (checking `src/**` only):
- `src/server/db/**`
- `src/server/auth.ts`
- `src/server/context.ts`
- `src/server/seed/**`

This structural test prevents raw `db` usage in services or anywhere else.

## RBAC Design

The 8 permissions are checked in services via `assertCan(ctx, perm)`:
1. **invite.manage** → Owner, Admin
2. **member.manage** → Owner, Admin
3. **team.manage** → Owner, Admin
4. **project.write** → Owner, Admin, Manager
5. **crm.write** → Owner, Admin, Manager
6. **task.deleteAny** → Owner, Admin, Manager
7. **comment.deleteAny** → Owner, Admin, Manager
8. **attachment.deleteAny** → Owner, Admin, Manager

Plus special rules:
- `canInviteRole(actor, inviteRole)` → limits who can invite what role
- `canChangeRole(actor, target, newRole)` → prevents demotion of Owner, limits Admin self-changes
- `canRemove(actor, target)` → Owner removes any, Admin removes Manager/Member only

## Data Model

| Table | Key Columns | FK Scope |
|-------|-------------|----------|
| workspace | id, slug (unique), timezone | — |
| member | userId (unique), workspaceId, role | → user, → workspace |
| invite | tokenHash (unique), workspaceId, expiresAt, usedAt? | → workspace |
| team | workspaceId, nameKey (unique per ws) | → workspace |
| team_member | teamId, userId, workspaceId | → team, → user |
| project | workspaceId, name, dueDate?, status, leadId?, teamId?, customerId? | → workspace, → user, → team, → customer |
| task | projectId, status, position, assigneeId?, createdById | → project, → user |
| comment | taskId, authorId, body, editedAt? | → task, → user |
| attachment | taskId, uploaderId, originalName, storedName | → task, → user |
| customer | workspaceId, name, contactEmail? | → workspace |
| deal | customerId, stage, valueCents, closeDate? | → customer |
| notification | recipientId, actorId, type, readAt? | → user |
| activity | workspaceId, actorId, itemType, itemId, projectId? | → workspace (no FK to item, survives deletion) |

All tables include `workspaceId` except `workspace` itself. Dates are YYYY-MM-DD strings, instants are UTC milliseconds. Money is integer cents.

## Key Design Decisions

### Deterministic AI Assistant (No LLM Required)
The assistant parses questions deterministically:
1. **Parse** → extract intent (filter by team, project, customer, date range)
2. **Run** → execute tenant-scoped read queries, never dynamic SQL
3. **Summarize** → rank by severity (days overdue, blocked tasks, etc.)
4. **Optional Ollama** → if enabled and available, rephrase the summary only (does not access DB)

Flagship example: "Show me all overdue projects assigned to the development team and summarize the biggest risks" → returns Development-team overdue projects with a ranked risk summary.

### Server Actions Over API Routes
Mutations use `"use server"` actions wrapped in `defineAction`, which:
- Parses zod input
- Calls the service
- Maps errors to safe messages
- Returns `{ ok: true; data } | { ok: false; error }`

Route handlers exist only for:
- Better Auth (`/api/auth/[...all]`)
- Notifications polling (`GET /api/notifications`)
- Attachment upload (`POST /api/tasks/{taskId}/attachments`)
- Attachment download (`GET /api/attachments/{id}`)

### Single Source of Truth for Risk
`src/server/domain/risk.ts` is the only place that defines overdue/at-risk logic:
- `isTaskOverdue(task, today)`
- `projectHealth(project, tasks, today)` (used by dashboard, project list, assistant, tests)

### Synchronous Transactions
better-sqlite3 uses synchronous transactions. Never pass an `async` callback to `db.transaction`.

### Version-Checked Edits
Tasks track a version column. Concurrent edits are detected via `WHERE version = expected` and return a CONFLICT error.

## Known Shortcomings (By Design)

- **No CSP yet:** Planned for hardening pass
- **In-memory rate limiter:** Per-process; suitable for dev/SMB only
- **SQLite single-node:** Not for high-concurrency; fine for ~10k tasks per workspace
- **No email, real-time, billing:** Omitted to keep scope tight for a portfolio MVP
- **Dashboard aggregations in JS:** Scales fine for SMB, move to SQL `GROUP BY` if exceeding ~10k tasks

## Related Files

- `CLAUDE.md` → Product description, stack, and architecture rules
