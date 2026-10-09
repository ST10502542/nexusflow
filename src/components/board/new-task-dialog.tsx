"use client";

import { Loader2Icon, PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/components/forms/form-field";
import { TaskFields, type Person } from "@/components/tasks/task-form";
import { createTask } from "@/server/actions/tasks";

function NewTaskDialog({ projectId, members, onClose }: { projectId: string; members: Person[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ message: string; fe: Record<string, string[]> } | null>(null);
  const fe = error?.fe ?? {};

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(e.currentTarget).entries()) as { title: string };
    start(async () => {
      const r = await createTask({ ...input, projectId });
      if (!r.ok) return setError({ message: r.error.message, fe: r.error.fieldErrors ?? {} });
      toast.success("Task created");
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form className="grid gap-4" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>It will be added to To Do.</DialogDescription>
          </DialogHeader>
          <FormError message={error && Object.keys(fe).length === 0 ? error.message : undefined} />
          <TaskFields members={members} errors={fe} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />} Create task
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewTaskButton(props: { projectId: string; members: Person[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon /> New task
      </Button>
      {open && <NewTaskDialog key="new-task" {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
