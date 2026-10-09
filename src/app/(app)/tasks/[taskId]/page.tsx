import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { DueChip, PriorityMarker, STATUS_META } from "@/components/board/task-meta";
import { AttachmentList } from "@/components/tasks/attachment-list";
import { AttachmentUpload } from "@/components/tasks/attachment-upload";
import { CommentForm } from "@/components/tasks/comment-form";
import { CommentList } from "@/components/tasks/comment-list";
import { EditTaskForm } from "@/components/tasks/task-form";
import { buttonVariants } from "@/components/ui/button";
import { requirePageCtx } from "@/server/context";
import { AppError } from "@/server/errors";
import { getTask } from "@/server/services/tasks";

export const metadata = { title: "Task" };

export default async function TaskPage({ params }: PageProps<"/tasks/[taskId]">) {
  const ctx = await requirePageCtx();
  const { taskId } = await params;
  let t;
  try {
    t = getTask(ctx, taskId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const back = `/projects/${t.projectId}`;
  return (
    <>
      <PageHeader
        title={t.title}
        description={`In ${t.projectName} · ${STATUS_META[t.status].label}`}
        actions={
          <Link href={back} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeftIcon /> Back to board
          </Link>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <PriorityMarker priority={t.priority} />
        <DueChip dueDate={t.dueDate} overdue={t.overdue} />
      </div>
      <div className="max-w-2xl">
        {/* Keyed on version so a refresh after a conflict or save remounts the uncontrolled fields with the latest values. */}
        <EditTaskForm
          key={t.version}
          task={{
            id: t.id,
            version: t.version,
            title: t.title,
            description: t.description,
            assigneeId: t.assignee?.id ?? null,
            priority: t.priority,
            dueDate: t.dueDate,
            status: t.status,
          }}
          members={t.members}
          canDelete={t.canDelete}
          backHref={back}
        />
      </div>
      <div className="grid max-w-2xl gap-6">
        <section aria-labelledby="comments-h" className="surface grid gap-4 p-5">
          <h2 id="comments-h" className="text-base font-semibold">
            Comments ({t.comments.length})
          </h2>
          <CommentList comments={t.comments} tz={ctx.timezone} />
          <CommentForm taskId={t.id} />
        </section>
        <section aria-labelledby="attachments-h" className="surface grid gap-4 p-5">
          <h2 id="attachments-h" className="text-base font-semibold">
            Attachments ({t.attachments.length})
          </h2>
          <AttachmentList attachments={t.attachments} tz={ctx.timezone} />
          <AttachmentUpload taskId={t.id} />
        </section>
      </div>
    </>
  );
}
