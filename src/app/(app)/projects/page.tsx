import { FolderKanbanIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { NativeSelect } from "@/components/forms/native-select";
import { NewProjectButton } from "@/components/projects/project-actions";
import { HealthBadge, STATUS_LABEL, StatusBadge } from "@/components/projects/project-badges";
import { Button, buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { PROJECT_STATUSES } from "@/server/db/schema";
import { can } from "@/server/rbac";
import { listCustomerOptions } from "@/server/services/customers";
import { listEmployees } from "@/server/services/members";
import { listProjects } from "@/server/services/projects";
import { listTeams } from "@/server/services/teams";

export const metadata = { title: "Projects" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const ctx = await requirePageCtx();
  const sp = await searchParams;
  const teams = listTeams(ctx);
  const status = PROJECT_STATUSES.find((s) => s === first(sp.status));
  const teamId = teams.find((t) => t.id === first(sp.team))?.id;
  const projects = listProjects(ctx, { status, teamId });
  const filtered = !!(status || teamId);
  const canWrite = can(ctx.role, "project.write");
  const people = listEmployees(ctx).map((e) => ({ id: e.userId, name: e.name }));
  const newButton = canWrite ? <NewProjectButton teams={teams} people={people} customers={listCustomerOptions(ctx)} /> : undefined;

  return (
    <>
      <PageHeader title="Projects" description="Track progress and spot what is slipping." actions={newButton} />
      <form key={JSON.stringify(sp)} method="get" className="flex flex-wrap items-end gap-3" aria-label="Filter projects">
        <label className="space-y-1.5 text-sm font-medium">
          <span className="block">Status</span>
          <NativeSelect name="status" defaultValue={status ?? ""} className="block h-9 min-w-36">
            <option value="">All statuses</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span className="block">Team</span>
          <NativeSelect name="team" defaultValue={teamId ?? ""} className="block h-9 min-w-44 normal-case">
            <option value="">All teams</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit" className="h-9">
          Apply
        </Button>
        {filtered && (
          <Link href="/projects" className={buttonVariants({ variant: "ghost", className: "h-9" })}>
            Clear
          </Link>
        )}
      </form>

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderKanbanIcon}
          title={filtered ? "No projects match" : "No projects yet"}
          description={
            filtered
              ? "Try a different filter."
              : canWrite
                ? "Create your first project to start tracking work."
                : "Your managers have not created any projects yet."
          }
          action={filtered ? undefined : newButton}
        />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Team</TableHead>
                <TableHead>Lead</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="w-44">Progress</TableHead>
                <TableHead>Health</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-64 font-medium">
                    <Link href={`/projects/${p.id}`} className="block truncate hover:underline" title={p.name}>
                      {p.name}
                    </Link>
                  </TableCell>
                  <TableCell>{p.team?.name ?? "—"}</TableCell>
                  <TableCell>{p.lead?.name ?? "—"}</TableCell>
                  <TableCell>
                    <StatusBadge status={p.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{p.dueDate ? formatDate(p.dueDate) : "—"}</TableCell>
                  <TableCell>
                    {p.taskCount === 0 ? (
                      <span className="text-muted-foreground">No tasks</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Progress value={p.pctDone} aria-label={`${p.name} progress`} className="flex-1" />
                        <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{p.pctDone}%</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <HealthBadge badge={p.badge} daysOverdue={p.daysOverdue} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
