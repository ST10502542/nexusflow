"use client";

import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { NativeSelect } from "@/components/forms/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useRunAction } from "@/hooks/use-run-action";
import { changeRole, removeMember } from "@/server/actions/team";

export type EmployeeRow = {
  memberId: string;
  name: string;
  email: string;
  role: string;
  teams: { id: string; name: string }[];
  openTaskCount: number;
  isSelf: boolean;
  /** Roles the viewer may assign to this person (empty = read-only). Computed server-side from rbac. */
  roleOptions: ("admin" | "manager" | "member")[];
  canRemove: boolean;
};

export function EmployeesTable({ employees }: { employees: EmployeeRow[] }) {
  const { pending, run } = useRunAction();
  const [removing, setRemoving] = useState<EmployeeRow | null>(null);
  const showActions = employees.some((e) => e.canRemove);
  return (
    <>
      <div className="surface overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Teams</TableHead>
              <TableHead className="text-right">Open tasks</TableHead>
              {showActions && (
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {employees.map((e) => (
              <TableRow key={e.memberId}>
                <TableCell className="max-w-64">
                  <div className="truncate font-medium" title={e.name}>
                    {e.name}
                    {e.isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground" title={e.email}>
                    {e.email}
                  </div>
                </TableCell>
                <TableCell>
                  {e.roleOptions.length > 0 ? (
                    <NativeSelect
                      aria-label={`Role for ${e.name}`}
                      value={e.role}
                      disabled={pending}
                      onChange={(ev) =>
                        run(() => changeRole({ memberId: e.memberId, role: ev.target.value as "admin" }), {
                          success: "Role updated",
                        })
                      }
                    >
                      {[...new Set([e.role, ...e.roleOptions])].sort().map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Badge variant={e.role === "owner" ? "default" : "secondary"} className="capitalize">
                      {e.role}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  {e.teams.length === 0 ? (
                    <span className="text-muted-foreground">None</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {e.teams.map((t) => (
                        <Badge key={t.id} variant="outline">
                          {t.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{e.openTaskCount}</TableCell>
                {showActions && (
                  <TableCell>
                    {e.canRemove && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${e.name}`}
                        onClick={() => setRemoving(e)}
                      >
                        <Trash2Icon />
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? ""}?`}
        description="They lose access immediately and their tasks become unassigned. Their past comments and activity stay."
        confirmLabel="Remove member"
        pending={pending}
        onConfirm={() =>
          removing &&
          run(() => removeMember({ memberId: removing.memberId }), {
            success: "Member removed",
            onOk: () => setRemoving(null),
          })
        }
      />
    </>
  );
}
