"use client";

import { Loader2Icon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { PRIORITIES, PRIORITY_META, STATUSES, STATUS_META, type TaskPriority, type TaskStatus } from "@/components/board/task-meta";
import { FormError, FormField } from "@/components/forms/form-field";
import { Select } from "@/components/projects/project-actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRunAction } from "@/hooks/use-run-action";
import { deleteTask, updateTask } from "@/server/actions/tasks";

export type Person = { userId: string; name: string };
export type TaskFormValues = {
  id: string;
  version: number;
  title: string;
  description: string | null;
  assigneeId: string | null;
  priority: TaskPriority;
  dueDate: string | null;
  status: TaskStatus;
};

/** Field set shared by the New task dialog and the edit form. `task` pre-fills it. */
export function TaskFields({ task, members, errors }: { task?: TaskFormValues; members: Person[]; errors: Record<string, string[]> }) {
  return (
    <>
      <FormField id="title" label="Title" defaultValue={task?.title} maxLength={200} autoFocus required error={errors.title?.[0]} />
      <div className="space-y-1.5">
        <Label htmlFor="description">Description</Label>
        <Textarea id="description" name="description" defaultValue={task?.description ?? ""} maxLength={5000} rows={4} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          id="assigneeId"
          label="Assignee"
          value={task?.assigneeId}
          options={members.map((m) => ({ id: m.userId, name: m.name }))}
          none="Unassigned"
          error={errors.assigneeId?.[0]}
        />
        <Select
          id="priority"
          label="Priority"
          value={task?.priority ?? "medium"}
          options={PRIORITIES.map((p) => ({ id: p, name: PRIORITY_META[p].label }))}
          error={errors.priority?.[0]}
        />
        <FormField id="dueDate" label="Due date" type="date" defaultValue={task?.dueDate ?? ""} error={errors.dueDate?.[0]} />
        {task && (
          <Select
            id="status"
            label="Status"
            value={task.status}
            options={STATUSES.map((s) => ({ id: s, name: STATUS_META[s].label }))}
            error={errors.status?.[0]}
          />
        )}
      </div>
    </>
  );
}

type FormErr = { code: string; message: string; fe: Record<string, string[]> };

/** Edit form with optimistic-concurrency handling: a stale version shows a banner with a "Load latest" action. */
export function EditTaskForm({ task, members, canDelete, backHref }: { task: TaskFormValues; members: Person[]; canDelete: boolean; backHref: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { pending: deleting, run } = useRunAction();
  const [version, setVersion] = useState(task.version);
  const [error, setError] = useState<FormErr | null>(null);
  const [confirm, setConfirm] = useState(false);
  const fe = error?.fe ?? {};
  const conflict = error?.code === "CONFLICT";

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(e.currentTarget).entries()) as { title: string };
    start(async () => {
      const r = await updateTask({ ...input, taskId: task.id, version });
      if (!r.ok) return setError({ code: r.error.code, message: r.error.message, fe: r.error.fieldErrors ?? {} });
      setError(null);
      setVersion(r.data.version);
      toast.success("Task saved");
      router.refresh();
    });
  }

  return (
    <>
      <form className="surface grid gap-4 p-5" onSubmit={submit} noValidate aria-label="Edit task">
        {conflict ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <span>{error.message}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => router.refresh()}>
              <RefreshCwIcon /> Load latest
            </Button>
          </div>
        ) : (
          <FormError message={error && Object.keys(fe).length === 0 ? error.message : undefined} />
        )}
        <TaskFields task={task} members={members} errors={fe} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {canDelete && (
              <Button type="button" variant="outline" onClick={() => setConfirm(true)} aria-label={`Delete ${task.title}`}>
                <Trash2Icon /> Delete
              </Button>
            )}
          </div>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />} Save changes
          </Button>
        </div>
      </form>
      <ConfirmDialog
        key={`delete-task-${task.id}`}
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${task.title}?`}
        description="This permanently deletes the task. This can't be undone."
        confirmLabel="Delete task"
        pending={deleting}
        onConfirm={() =>
          run(() => deleteTask({ taskId: task.id }), {
            success: "Task deleted",
            onOk: () => router.push(backHref),
          })
        }
      />
    </>
  );
}
