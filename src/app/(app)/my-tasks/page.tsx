import { ListChecksIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { DueChip, PriorityMarker, STATUS_META } from "@/components/board/task-meta";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageCtx } from "@/server/context";
import { myTasks } from "@/server/services/tasks";

export const metadata = { title: "My tasks" };

export default async function MyTasksPage() {
  const ctx = await requirePageCtx();
  const tasks = myTasks(ctx);
  const overdue = tasks.filter((t) => t.overdue).length;
  return (
    <>
      <PageHeader
        title="My tasks"
        description={
          tasks.length === 0
            ? "Open tasks assigned to you, overdue first."
            : `${tasks.length} open ${tasks.length === 1 ? "task" : "tasks"}${overdue ? `, ${overdue} overdue` : ""}`
        }
      />
      {tasks.length === 0 ? (
        <EmptyState
          icon={ListChecksIcon}
          title="You're all caught up"
          description="Nothing is assigned to you right now. Tasks assigned to you will show up here."
          action={
            <Link href="/projects" className={buttonVariants({ variant: "outline" })}>
              Browse projects
            </Link>
          }
        />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="max-w-80 font-medium">
                    <Link href={`/tasks/${t.id}`} className="block truncate hover:underline" title={t.title}>
                      {t.title}
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-56">
                    <Link href={`/projects/${t.projectId}`} className="block truncate text-muted-foreground hover:underline" title={t.projectName}>
                      {t.projectName}
                    </Link>
                  </TableCell>
                  <TableCell>{STATUS_META[t.status].label}</TableCell>
                  <TableCell>
                    <PriorityMarker priority={t.priority} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {t.dueDate ? <DueChip dueDate={t.dueDate} overdue={t.overdue} /> : <span className="text-muted-foreground">No date</span>}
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
