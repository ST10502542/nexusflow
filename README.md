# NexusFlow

**A lightweight business operations platform** combining project management, kanban boards, light CRM, and team collaboration. Built as a portfolio MVP with zero paid dependencies. All data is fictional demo data.

NexusFlow brings together the team coordination of Monday.com, the task execution of ClickUp, and customer relationship basics, all in a single workspace. Multi-tenant RBAC, copyable invite links, a rule-based AI Operations Assistant, and an overdue/at-risk dashboard help teams stay aligned and proactive.

![NexusFlow dashboard](docs/screenshots/home.png)

## Live demo

https://ldi-nexusflow.onrender.com

It runs on a free Render instance, so the first load can take up to a minute while it wakes. The demo data resets each time it wakes. Click **Explore the demo** on the login page, or sign in with one of the demo accounts below.

## Features

- **Workspaces & RBAC**: Owner, Admin, Manager, Member roles with granular permissions (invite, role change, team management, project/customer write, task/comment deletion)
- **Projects & Kanban**: Organize work by project, drag-and-drop tasks across columns (To Do, In Progress, Blocked, Done) with keyboard support, health badges (overdue/at-risk), and progress tracking
- **Task Management**: Titles, descriptions, priority, assignee, due dates, comments, attachments (images, PDF, TXT, CSV, DOCX, XLSX up to 10 MB), and activity history
- **Teams**: Organize people; tasks roll up to team performance metrics (completion rate, on-time delivery)
- **Customers & Deals**: Light CRM. Track customer relationships, pipeline deals (lead → qualified → proposal → won/lost), and won revenue by month
- **AI Operations Assistant**: Ask "Show me all overdue projects assigned to the development team and summarize the biggest risks" and get a ranked list of projects and a risk summary (days overdue, % done, blocked tasks, unassigned team members) via deterministic parsing and optional local Ollama rewording
- **Dashboard**: KPI cards (revenue this/last month with trend, task completion, team performance), charts (12-month revenue, team on-time rates, project status donut), top customers, activity feed, and at-risk projects
- **Notifications**: Task assignments, task comments, role changes; newest 20 always available; mark read individually or all at once
- **Activity Log**: Every action timestamped and scoped to workspace; survives item deletion
- **Timezone Support**: Per-workspace timezone (IANA); dates are always "today" in the workspace timezone, never UTC

## Quick Start

**Prerequisites:** Node.js 24+ (tested on Node 24.21), npm 11

```bash
npm install
npm run setup    # Migrate DB and seed demo data
npm run dev      # Start dev server
```

Open **http://localhost:3000** and click "Explore the demo" to see a fully seeded workspace.

> **Note on npm 11:** better-sqlite3 v12 ships prebuilt binaries, so no C++ compiler or Python is needed. Install-script approvals for better-sqlite3, sharp and esbuild are pre-approved in `package.json` (`allowScripts`). If your npm still blocks them, run `npm install-scripts approve better-sqlite3`.

### Demo Credentials

Sign in with any of these to explore all four role levels:

| Email                   | Name           | Role    | Password |
|-------------------------|----------------|---------|----------|
| owner@acme.test         | Olivia Park    | Owner   | demo1234 |
| admin@acme.test         | Adam Reyes     | Admin   | demo1234 |
| manager@acme.test       | Maya Chen      | Manager | demo1234 |
| member@acme.test        | Leo Martins    | Member  | demo1234 |

**Demo workspace restrictions:** Invites, role changes, and member removal are disabled to preserve the seed state. **Sign up a fresh workspace** (any email) to try full member management.

## Configuration

All runtime config is in `.env.example` (never commit `.env` or `.env.local`):

| Variable | Default | Purpose |
|----------|---------|---------|
| `DATABASE_URL` | `./data/nexusflow.db` | SQLite file path (created if missing) |
| `UPLOAD_DIR` | `./data/uploads` | Attachment storage directory |
| `BETTER_AUTH_SECRET` | Auto-generated (dev only) | Session signing key; production requires 32+ random chars |
| `BETTER_AUTH_URL` | `http://localhost:3000` | Auth callback origin (change for deployed URL) |
| `ASSISTANT_LLM` | `auto` | `auto` = use Ollama if available, `off` = disable |
| `OLLAMA_URL` | `http://localhost:11434` | Local Ollama endpoint |
| `OLLAMA_MODEL` | (empty) | Model name for rewording (e.g., `mistral`, `neural-chat`) |
| `TRUST_PROXY` | `false` | Set `true` only behind exactly one reverse proxy setting `x-forwarded-for` |

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start dev server (Turbopack, HMR) on port 3000 |
| `npm run build` | Next.js production build |
| `npm start` | Start production server (requires `build` first) |
| `npm run typecheck` | Check TypeScript without emitting |
| `npm run lint` | ESLint pass |
| `npm test` | Unit tests (Vitest, 278 tests) |
| `npm run test:watch` | Unit tests in watch mode |
| `npm run test:e2e` | End-to-end tests (Playwright, 95 tests) |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:generate` | Generate new migration from schema changes |
| `npm run db:seed` | Seed/reset demo data |
| `npm run setup` | Full one-command setup: migrate + seed |

## Testing

**Unit Tests** (278 tests in 29 files, `tests/unit/`): Services, domain logic, RBAC, tenant isolation, data guards.
- Fresh in-memory SQLite per test file
- Covers signup, invites, projects, tasks, comments, attachments, notifications, activity, CRM, metrics, assistant parsing, and the tenant isolation guard test

**E2E Tests** (95 tests in 10 specs, `tests/e2e/`, Playwright): Auth flows, demo workspace, kanban drag/keyboard, responsive dashboard, assistant query.
- Separate SQLite database for test runs
- Validates full user journeys from login to deleting a task

## Tech Stack

| Layer | Packages |
|-------|----------|
| **Framework** | Next.js 16 (App Router, Server Actions, Turbopack), React 19, TypeScript 5 |
| **Database** | SQLite 3 (via better-sqlite3) + Drizzle ORM + Drizzle Kit |
| **Auth** | Better Auth (email+password core, sessions, hashing; custom workspaces/roles/invites) |
| **Styling** | Tailwind 4, shadcn/ui (copied components), lucide-react icons, next-themes |
| **Forms & Validation** | Zod 4 |
| **Kanban** | @dnd-kit/core 6, @dnd-kit/sortable 10 (drag-and-drop, keyboard support) |
| **Charts** | Recharts 3 (12-month revenue, team metrics, status donut) |
| **Notifications** | Sonner (toast UI) |
| **Testing** | Vitest 5 (unit), Playwright 1.64 (e2e) |
| **Scripts** | tsx 4 (TypeScript CLI for migrations and seeding) |

**Zero paid services:** No hosted database, no API keys, no email service. Optional local Ollama for AI rewording.

## Security

- **Password hashing:** Better Auth (scrypt, pure JavaScript)
- **Rate limiting:** In-memory, per-process; applied to signup, sign-in, demo, invite-accept, and assistant queries
- **CSRF:** Next.js server actions check Origin header
- **Invite tokens:** SHA-256 hashed, single-use via atomic claim, 7-day expiry
- **Uploads:** Allowlist (images, PDF, TXT, CSV, DOCX, XLSX), 10 MB cap, safe filenames, served with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`
- **XSS:** User content rendered as plain text; the bundled shadcn chart component uses fixed (non-user) config
- **Tenant isolation:** All reads and writes scoped by `workspaceId` via `tenant(ctx)` helper; structural test (`tenant-guard.test.ts`) prevents raw database imports outside the isolation boundary
- **Error handling:** No stack traces or internal details leaked to clients; all errors mapped to safe messages

## Known Limitations

- **No Content Security Policy yet:** CSP directives for inline scripts and style nonces are not deployed; planned for a hardening pass
- **In-memory rate limiter:** Per-action tracking is in-memory and per-process; add a reverse proxy rate limiter for multi-instance deployments. With `TRUST_PROXY=false`, all clients share one rate-limit key per action, so one user can exhaust the budget for others (e.g., one client can block demo access for 15 minutes).
- **No per-user write/upload quotas:** Authenticated users have no limits on task creation, comment volume, or attachment uploads
- **SQLite single-node:** Not suitable for high-concurrency multi-machine deployments; fine for SMB workspaces (up to ~10k tasks per workspace before dashboard aggregations should move to SQL `GROUP BY`)
- **Dashboard aggregations:** KPIs computed in JavaScript over workspace rows; scales comfortably for SMBs, move to SQL if exceeding ~10k tasks
- **No email, real-time, or billing:** By design, these are omitted to keep the scope minimal for a portfolio project
- **npm audit:** 4 moderate esbuild advisories in drizzle-kit CLI (not reachable at runtime); these do not block builds

## Architecture

For a detailed breakdown of modules, data flow, tenant isolation, and design decisions, see `docs/architecture.md`.

## Contributing

This is a portfolio MVP; contributions are welcome but the scope is locked to the features above.

## License

All rights reserved, view only. See [LICENSE](LICENSE).
