"use client";

import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon, UsersRoundIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { FormField } from "@/components/forms/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRunAction } from "@/hooks/use-run-action";
import { createTeam, deleteTeam, renameTeam, setTeamMembers } from "@/server/actions/team";

type TeamRow = { id: string; name: string; members: { userId: string; name: string }[] };
type Person = { userId: string; name: string };
type Dlg = { kind: "create" } | { kind: "rename" | "members" | "delete"; team: TeamRow } | null;

export function TeamsPanel({ teams, people, canManage }: { teams: TeamRow[]; people: Person[]; canManage: boolean }) {
  const { pending, run } = useRunAction();
  const [dlg, setDlg] = useState<Dlg>(null);
  const close = () => setDlg(null);
  // Remount dialogs per open so form state never leaks between uses.
  const k = dlg ? dlg.kind + ("team" in dlg ? dlg.team.id : "") : "closed";
  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={() => setDlg({ kind: "create" })}>
            <PlusIcon /> New team
          </Button>
        </div>
      )}
      {teams.length === 0 ? (
        <EmptyState
          icon={UsersRoundIcon}
          title="No teams yet"
          description={
            canManage ? "Group people into teams so projects have an owner group." : "Your admins have not created any teams yet."
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((t) => (
            <li key={t.id} className="surface space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="min-w-0 truncate font-semibold" title={t.name}>
                  {t.name}
                </h3>
                <Badge variant="secondary" className="tabular-nums">
                  {t.members.length} {t.members.length === 1 ? "member" : "members"}
                </Badge>
              </div>
              <p className="min-h-5 text-sm text-muted-foreground">
                {t.members.length ? t.members.map((m) => m.name).join(", ") : "No members yet"}
              </p>
              {canManage && (
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => setDlg({ kind: "members", team: t })}>
                    <UsersRoundIcon /> Members
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Rename ${t.name}`}
                    onClick={() => setDlg({ kind: "rename", team: t })}
                  >
                    <PencilIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => setDlg({ kind: "delete", team: t })}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <NameDialog
        key={`name-${k}`}
        open={dlg?.kind === "create" || dlg?.kind === "rename"}
        title={dlg?.kind === "rename" ? "Rename team" : "New team"}
        initial={dlg?.kind === "rename" ? dlg.team.name : ""}
        pending={pending}
        onClose={close}
        onSubmit={(name) =>
          run(() => (dlg?.kind === "rename" ? renameTeam({ teamId: dlg.team.id, name }) : createTeam({ name })), {
            success: dlg?.kind === "rename" ? "Team renamed" : "Team created",
            onOk: close,
          })
        }
      />
      <MembersDialog
        key={`members-${k}`}
        team={dlg?.kind === "members" ? dlg.team : null}
        people={people}
        pending={pending}
        onClose={close}
        onSave={(teamId, userIds) =>
          run(() => setTeamMembers({ teamId, userIds }), { success: "Team members updated", onOk: close })
        }
      />
      <ConfirmDialog
        open={dlg?.kind === "delete"}
        onOpenChange={(o) => !o && close()}
        title={`Delete ${dlg?.kind === "delete" ? dlg.team.name : "team"}?`}
        description="Projects on this team are kept but will have no team. Nothing else is deleted."
        confirmLabel="Delete team"
        pending={pending}
        onConfirm={() =>
          dlg?.kind === "delete" &&
          run(() => deleteTeam({ teamId: dlg.team.id }), { success: "Team deleted", onOk: close })
        }
      />
    </div>
  );
}

function NameDialog({
  open,
  title,
  initial,
  pending,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  initial: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const empty = name.trim() === "";
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!empty) onSubmit(name.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Team names are unique in your workspace.</DialogDescription>
          </DialogHeader>
          <FormField
            id="team-name"
            label="Team name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
          <DialogFooter>
            <Button type="submit" disabled={pending || empty}>
              {pending && <Loader2Icon className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MembersDialog({
  team,
  people,
  pending,
  onClose,
  onSave,
}: {
  team: TeamRow | null;
  people: Person[];
  pending: boolean;
  onClose: () => void;
  onSave: (teamId: string, userIds: string[]) => void;
}) {
  const [picked, setPicked] = useState(() => new Set(team?.members.map((m) => m.userId)));
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <Dialog open={!!team} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Members of {team?.name}</DialogTitle>
          <DialogDescription>Select who belongs to this team.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {people.map((p) => (
            <li key={p.userId}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={picked.has(p.userId)}
                  onChange={() => toggle(p.userId)}
                />
                <span className="truncate">{p.name}</span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button disabled={pending || !team} onClick={() => team && onSave(team.id, [...picked])}>
            {pending && <Loader2Icon className="animate-spin" />} Save members
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
