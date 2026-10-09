import { FolderPlusIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import {
  ActivityWidget,
  CustomersWidget,
  KpiRow,
  ProjectsWidget,
  RevenueWidget,
  TasksWidget,
  TeamWidget,
} from "@/components/dashboard/widgets";
import { buttonVariants } from "@/components/ui/button";
import { requirePageCtx } from "@/server/context";
import { getDashboard } from "@/server/services/dashboard";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await requirePageCtx();
  const d = getDashboard(ctx);
  const firstName = ctx.userName.split(/\s+/)[0];
  const isNew =
    d.projects.total === 0 &&
    d.customers.total === 0 &&
    d.activity.length === 0 &&
    d.tasks.byColumn.every((c) => c.count === 0);

  return (
    <>
      <PageHeader
        title={`Welcome, ${firstName}`}
        description={`Here is what is happening in ${ctx.workspaceName}.`}
      />
      {isNew ? (
        <EmptyState
          icon={FolderPlusIcon}
          title="Create your first project"
          description="Projects hold your tasks, deadlines and team. Start one and your dashboard will fill in."
          action={
            <Link href="/projects" className={buttonVariants({ size: "lg" })}>
              Create your first project
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          <KpiRow d={d} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <RevenueWidget d={d} className="md:col-span-2 xl:col-span-3" />
            <TasksWidget d={d} />
            <TeamWidget d={d} className="md:col-span-2" />
            <CustomersWidget d={d} className="md:col-span-2" />
            <ProjectsWidget d={d} className="md:col-span-1 xl:col-span-2" />
            <ActivityWidget d={d} className="md:col-span-1 xl:col-span-2" />
          </div>
        </div>
      )}
    </>
  );
}
