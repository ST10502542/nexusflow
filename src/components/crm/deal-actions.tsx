"use client";

import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { type DealStage, STAGE_ORDER, STAGES } from "@/components/crm/deal-stage";
import { FormError, FormField } from "@/components/forms/form-field";
import { Select } from "@/components/forms/select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRunAction } from "@/hooks/use-run-action";
import { createDeal, deleteDeal, updateDeal } from "@/server/actions/crm";

export type DealFormValues = { id: string; title: string; valueCents: number; stage: DealStage; closeDate: string | null };

const STAGE_OPTIONS = STAGE_ORDER.map((id) => ({ id, name: STAGES[id].label }));

function DealFormDialog({ customerId, deal, onClose }: { customerId: string; deal?: DealFormValues; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ message: string; fe: Record<string, string[]> } | null>(null);
  const fe = error?.fe ?? {};
  const formError = error && Object.keys(fe).length === 0 ? error.message : undefined;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = { ...(Object.fromEntries(new FormData(e.currentTarget).entries()) as { title: string; value: string }), customerId };
    start(async () => {
      const r = deal ? await updateDeal({ ...input, dealId: deal.id }) : await createDeal(input);
      if (!r.ok) return setError({ message: r.error.message, fe: r.error.fieldErrors ?? {} });
      toast.success(deal ? "Deal updated" : "Deal added");
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form className="grid gap-4" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{deal ? "Edit deal" : "New deal"}</DialogTitle>
            <DialogDescription>{deal ? "Update this deal or move it to another stage." : "Track a sales opportunity."}</DialogDescription>
          </DialogHeader>
          <FormError message={formError} />
          <FormField id="title" label="Title" defaultValue={deal?.title} maxLength={200} autoFocus required error={fe.title?.[0]} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="value"
              label="Value (USD)"
              inputMode="decimal"
              placeholder="0.00"
              defaultValue={deal ? (deal.valueCents / 100).toFixed(2) : ""}
              required
              error={fe.value?.[0]}
            />
            <Select id="stage" label="Stage" value={deal?.stage ?? "lead"} options={STAGE_OPTIONS} error={fe.stage?.[0]} />
          </div>
          <FormField id="closeDate" label="Close date" type="date" defaultValue={deal?.closeDate ?? ""} error={fe.closeDate?.[0]} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />} {deal ? "Save changes" : "Add deal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewDealButton({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon /> New deal
      </Button>
      {open && <DealFormDialog key="new-deal" customerId={customerId} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Row controls; only rendered by the server for roles with crm.write. */
export function DealRowActions({ customerId, deal }: { customerId: string; deal: DealFormValues }) {
  const { pending, run } = useRunAction();
  const [dlg, setDlg] = useState<"edit" | "delete" | null>(null);
  return (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" size="icon-sm" onClick={() => setDlg("edit")} aria-label={`Edit ${deal.title}`}>
        <PencilIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={() => setDlg("delete")} aria-label={`Delete ${deal.title}`}>
        <Trash2Icon />
      </Button>
      {dlg === "edit" && <DealFormDialog key={`edit-deal-${deal.id}`} customerId={customerId} deal={deal} onClose={() => setDlg(null)} />}
      <ConfirmDialog
        key={`delete-deal-${deal.id}`}
        open={dlg === "delete"}
        onOpenChange={(o) => !o && setDlg(null)}
        title={`Delete ${deal.title}?`}
        description="This permanently deletes the deal. This can't be undone."
        confirmLabel="Delete deal"
        pending={pending}
        onConfirm={() => run(() => deleteDeal({ dealId: deal.id, customerId }), { success: "Deal deleted", onOk: () => setDlg(null) })}
      />
    </div>
  );
}
