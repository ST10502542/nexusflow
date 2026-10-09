import { ActivityIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { KanbanBoard } from "@/components/board/kanban-board";
import { NewTaskButton } from "@/components/board/new-task-dialog";
import { ProjectActions } from "@/components/projects/project-actions";
import { HealthBadge, StatusBadge } from "@/components/projects/project-badges";
import { buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatDate } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { AppError } from "@/server/errors";
import { can } from "@/server/rbac";
import { listCustomerOptions } from "@/server/services/customers";
import { listEmployees } from "@/server/services/members";
import { getBoard } from "@/server/services/tasks";
import { listTeams } from "@/server/services/teams";

export const metadata = { title: "Project" };

export default async function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  const ctx = await requirePageCtx();
  const { projectId } = await params;
  let board;
  try {
    board = getBoard(ctx, projectId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const p = board.project;
  const canWrite = can(ctx.role, "project.write");
  const facts: [string, string][] = [
    ["Team", p.team?.name ?? "—"],
    ["Lead", p.lead?.name ?? "—"],
    ["Customer", p.customer?.name ?? "—"],
    ["Start", p.startDate ? formatDate(p.startDate) : "—"],
    ["Due", p.dueDate ? formatDate(p.dueDate) : "—"],
  ];
  return (
    <>
      <PageHeader
        title={p.name}
        description={p.description ?? undefined}
        actions={
          <>
            <Link href={`/projects/${p.id}/activity`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ActivityIcon /> Activity
            </Link>
            <NewTaskButton projectId={p.id} members={board.members} />
            {canWrite && (
              <ProjectActions
                project={{
                  id: p.id,
                  name: p.name,
                  description: p.description,
                  teamId: p.team?.id ?? null,
                  leadId: p.lead?.id ?? null,
                  customerId: p.customer?.id ?? null,
                  startDate: p.startDate,
                  dueDate: p.dueDate,
                  status: p.status,
                }}
                redirectTo="/projects"
                teams={listTeams(ctx)}
                customers={listCustomerOptions(ctx)}
                people={listEmployees(ctx).map((e) => ({ id: e.userId, name: e.name }))}
              />
            )}
          </>
        }
      />
      <div className="surface space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={p.status} />
          <HealthBadge badge={p.badge} daysOverdue={p.daysOverdue} />
        </div>
        <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-5">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {p.taskCount > 0 && (
          <div className="flex items-center gap-3">
            <Progress value={p.pctDone} aria-label="Task progress" className="flex-1" />
            <span className="text-sm text-muted-foreground tabular-nums">{p.pctDone}% done</span>
          </div>
        )}
      </div>
      <KanbanBoard columns={board.columns} />
    </>
  );
}
