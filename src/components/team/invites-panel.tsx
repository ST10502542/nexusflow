"use client";

import { CheckIcon, CopyIcon, Loader2Icon, MailPlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { NativeSelect } from "@/components/forms/native-select";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useRunAction } from "@/hooks/use-run-action";
import { createInvite, revokeInvite } from "@/server/actions/team";

type InviteRow = { id: string; role: string; createdAt: string; expiresAt: string };
type InviteRole = "admin" | "manager" | "member";

export function InvitesPanel({ invites, roles, readOnly = false }: { invites: InviteRow[]; roles: InviteRole[]; readOnly?: boolean }) {
  const { pending, run } = useRunAction();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<InviteRole>("member");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<InviteRow | null>(null);

  const closeDialog = () => {
    setOpen(false);
    setLink(null);
    setCopied(false);
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(link!);
      setCopied(true);
    } catch {
      toast.error("Could not copy. Select the link and copy it manually.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button disabled={readOnly} onClick={() => setOpen(true)}>
          <MailPlusIcon /> Invite person
        </Button>
      </div>
      {invites.length === 0 ? (
        <EmptyState
          icon={MailPlusIcon}
          title="No pending invites"
          description="Create an invite link and share it. Links work once and expire after 7 days."
        />
      ) : (
        <div className="surface overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Role</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Badge variant="secondary" className="capitalize">
                      {i.role}
                    </Badge>
                  </TableCell>
                  <TableCell>{i.createdAt}</TableCell>
                  <TableCell>{i.expiresAt}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Revoke ${i.role} invite`}
                      disabled={readOnly}
                      onClick={() => setRevoking(i)}
                    >
                      <XIcon />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{link ? "Invite link ready" : "Invite a person"}</DialogTitle>
            <DialogDescription>
              {link
                ? "Copy it now. For security the link is shown only once. It works once and expires in 7 days."
                : "They will join with the role you pick."}
            </DialogDescription>
          </DialogHeader>
          {link ? (
            <div className="space-y-1.5">
              <Label htmlFor="invite-link">Invite link</Label>
              <div className="flex gap-2">
                <Input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                <Button variant="outline" onClick={copy}>
                  {copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="invite-role">Role</Label>
              <NativeSelect
                id="invite-role"
                className="w-full"
                value={role}
                onChange={(e) => setRole(e.target.value as InviteRole)}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <DialogFooter>
            {link ? (
              <Button onClick={closeDialog}>Done</Button>
            ) : (
              <Button
                disabled={pending}
                onClick={() =>
                  run(() => createInvite({ role }), { onOk: (d) => setLink(`${window.location.origin}${d.url}`) })
                }
              >
                {pending && <Loader2Icon className="animate-spin" />} Create link
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="Revoke this invite?"
        description="The link will stop working immediately."
        confirmLabel="Revoke invite"
        pending={pending}
        onConfirm={() =>
          revoking &&
          run(() => revokeInvite({ inviteId: revoking.id }), { success: "Invite revoked", onOk: () => setRevoking(null) })
        }
      />
    </div>
  );
}
