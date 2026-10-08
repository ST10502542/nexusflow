import { FolderPlusIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requirePageCtx } from "@/server/context";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requirePageCtx();
  const firstName = ctx.userName.split(/\s+/)[0];
  return (
    <>
      <PageHeader
        title={`Welcome, ${firstName}`}
        description={`Here is what is happening in ${ctx.workspaceName}.`}
      />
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
    </>
  );
}
