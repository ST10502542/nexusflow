"use client";

import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FormError, FormField } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { STATUS_LABEL } from "@/components/projects/project-badges";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRunAction } from "@/hooks/use-run-action";
import type { ActionResult } from "@/server/action";
import { createProject, deleteProject, updateProject } from "@/server/actions/projects";

export type ProjectFormValues = {
  id: string;
  name: string;
  description: string | null;
  teamId: string | null;
  leadId: string | null;
  customerId: string | null;
  startDate: string | null;
  dueDate: string | null;
  status: keyof typeof STATUS_LABEL;
};
type Option = { id: string; name: string };
type Lists = { teams: Option[]; people: Option[] };

function ProjectFormDialog({
  project,
  teams,
  people,
  open,
  onClose,
}: Lists & { project?: ProjectFormValues; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ message: string; fe: Record<string, string[]> } | null>(null);
  const fe = error?.fe ?? {};
  const formError = error && Object.keys(fe).length === 0 ? error.message : undefined;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(e.currentTarget).entries()) as { name: string };
    start(async () => {
      let r: ActionResult<{ id: string } | object>;
      // Edit is a full replace server-side, so customerId (no picker until the CRM slice) is carried through.
      if (project) r = await updateProject({ ...input, projectId: project.id, customerId: project.customerId ?? "" });
      else r = await createProject(input);
      if (!r.ok) return setError({ message: r.error.message, fe: r.error.fieldErrors ?? {} });
      toast.success(project ? "Project updated" : "Project created");
      onClose();
      if (!project && "id" in r.data) router.push(`/projects/${r.data.id}`);
      else router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form className="grid gap-4" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{project ? "Edit project" : "New project"}</DialogTitle>
            <DialogDescription>{project ? "Update this project's details." : "Set up a project for your team."}</DialogDescription>
          </DialogHeader>
          <FormError message={formError} />
          <FormField id="name" label="Name" defaultValue={project?.name} maxLength={200} autoFocus required error={fe.name?.[0]} />
          <div className="space-y-1.5">
            <Label htmlFor="description">Description</Label>
            <Textarea id="description" name="description" defaultValue={project?.description ?? ""} maxLength={5000} rows={3} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select id="teamId" label="Team" value={project?.teamId} options={teams} none="No team" error={fe.teamId?.[0]} />
            <Select id="leadId" label="Lead" value={project?.leadId} options={people} none="No lead" error={fe.leadId?.[0]} />
            <FormField id="startDate" label="Start date" type="date" defaultValue={project?.startDate ?? ""} error={fe.startDate?.[0]} />
            <FormField id="dueDate" label="Due date" type="date" defaultValue={project?.dueDate ?? ""} error={fe.dueDate?.[0]} />
          </div>
          <Select
            id="status"
            label="Status"
            value={project?.status ?? "planning"}
            options={Object.entries(STATUS_LABEL).map(([id, name]) => ({ id, name }))}
            error={fe.status?.[0]}
          />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />} {project ? "Save changes" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Select({
  id,
  label,
  value,
  options,
  none,
  error,
}: {
  id: string;
  label: string;
  value?: string | null;
  options: Option[];
  none?: string;
  error?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        name={id}
        defaultValue={value ?? ""}
        className="block h-10 w-full normal-case"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        {none && <option value="">{none}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </NativeSelect>
      {error && (
        <p id={`${id}-error`} className="text-[0.8rem] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function NewProjectButton(props: Lists) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon /> New project
      </Button>
      {open && <ProjectFormDialog key="new-project" {...props} open onClose={() => setOpen(false)} />}
    </>
  );
}

/** Edit and delete controls; only rendered by the server for roles that may write. */
export function ProjectActions({ project, redirectTo, ...lists }: Lists & { project: ProjectFormValues; redirectTo?: string }) {
  const router = useRouter();
  const { pending, run } = useRunAction();
  const [dlg, setDlg] = useState<"edit" | "delete" | null>(null);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setDlg("edit")} aria-label={`Edit ${project.name}`}>
        <PencilIcon /> Edit
      </Button>
      <Button variant="outline" size="sm" onClick={() => setDlg("delete")} aria-label={`Delete ${project.name}`}>
        <Trash2Icon /> Delete
      </Button>
      {dlg === "edit" && <ProjectFormDialog key={`edit-${project.id}`} {...lists} project={project} open onClose={() => setDlg(null)} />}
      <ConfirmDialog
        key={`delete-${project.id}`}
        open={dlg === "delete"}
        onOpenChange={(o) => !o && setDlg(null)}
        title={`Delete ${project.name}?`}
        description="This permanently deletes the project and all of its tasks. This can't be undone."
        confirmLabel="Delete project"
        pending={pending}
        onConfirm={() =>
          run(() => deleteProject({ projectId: project.id }), {
            success: "Project deleted",
            onOk: () => {
              setDlg(null);
              if (redirectTo) router.push(redirectTo);
            },
          })
        }
      />
    </>
  );
}
