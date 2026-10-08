# CLAUDE.md
<!-- Software Factory rulebook. Keep 100-300 lines. Every time an agent makes a surprising mistake, add the rule that would have prevented it. -->

## Product
NexusFlow: a multi-tenant business operations app (projects, kanban, light CRM, team RBAC, dashboard, rule-based AI Operations Assistant) for small and mid-size companies; portfolio MVP, zero spend, one-command local run.

## Stack
Next.js 16 (App Router, server actions, Turbopack) + React 19 + TypeScript
SQLite file (data/nexusflow.db) via better-sqlite3 + Drizzle ORM (drizzle-kit for migrations)  [fallback if native install fails: @libsql/client; see Lessons]
Better Auth (email+password core only, drizzle adapter, nextCookies); workspaces/roles/invites are our own tables
Tailwind 4 + shadcn/ui (copied into src/components/ui) + lucide-react + next-themes + sonner
Recharts 3 (via shadcn chart), @dnd-kit/core 6 + @dnd-kit/sortable 10, Zod 4
Vitest 5 (unit), Playwright 1.64 (e2e), tsx (scripts)
AI assistant: deterministic parser + tenant-scoped queries; optional local Ollama via fetch (ASSISTANT_LLM=auto|off). No paid APIs.

## Commands
dev: npm run dev
build: npm run build
typecheck: npm run typecheck
lint: npm run lint
test: npm test        (e2e: npm run test:e2e)
migrate: npm run db:migrate   (schema change: npm run db:generate first)
seed: npm run db:seed         (one-command setup: npm run setup && npm run dev)

## Architecture rules
- Business logic lives in services. API routes stay thin.
- Backend dirs: src/server/**, src/app/api/**, scripts/**, drizzle/**   Frontend dirs: src/app/** (not api), src/components/**, src/hooks/**   Tests: tests/unit/** (vitest), tests/e2e/** (playwright)
- Tenant data is accessed ONLY through tenant(ctx) in src/server/db/tenant.ts; raw `@/server/db` imports are allowed only in src/server/db/**, auth.ts, context.ts, seed/**, scripts/** (enforced by tests/unit/tenant-guard.test.ts).
- Services take ctx first and enforce RBAC via src/server/rbac.ts; actions are thin defineAction wrappers (src/server/action.ts).
- Date-only fields are YYYY-MM-DD strings; "today" = todayIn(workspace.timezone). Overdue/at-risk logic lives only in src/server/domain/risk.ts.
- better-sqlite3 transactions are synchronous: never pass an async callback to db.transaction.
- Reuse existing helpers before writing new ones.
- Every query that touches user data is scoped by user/tenant id.
- Store timestamps in UTC; convert at the edge.

## Do not
- Do not create, read, or commit .env, *.key, *.pem, or secrets.json. Use .env.example with placeholder values.
- Do not add paid services, paid API keys, or anything that needs a credit card. Free, open-source only.
- Do not add a dependency that isn't in the approved spec.
- Do not log secrets, tokens, or raw payment/PII payloads.
- Do not commit directly to main. Do not push or merge: the human does that.
- Do not expose raw errors or stack traces to clients.

## Lessons learned (append-only)
<!-- - YYYY-MM-DD: <rule> (why: <what went wrong>) -->
- 2026-10-09: better-sqlite3 loads on Windows/Node 24, so it is the chosen driver (no libsql fallback); transactions are synchronous.
- 2026-10-09: Better Auth signUpEmail returns a synthetic user (no error) for a duplicate email; always confirm the user row exists before inserting dependent rows.
- 2026-10-09: `.env*` is gitignored; `!.env.example` must stay after it. Pre-tenant lookups (user by email, membership) live in src/server/db/identity.ts, not services.
- 2026-10-09: tenant(ctx) exposes no raw db. Services use t.select(fields, table, ...conds) (workspace filter pre-applied; chain joins/orderBy), t.insertMany/updateWhere/deleteWhere, and t.transaction((t) => ...) (sync). `unscopedDb` is for src/server/db/** only (guard test fails otherwise); pre-tenant writes go in db/identity.ts.

## Deeper docs
- docs/architecture.md
