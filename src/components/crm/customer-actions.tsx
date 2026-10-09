"use client";

import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FormError, FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRunAction } from "@/hooks/use-run-action";
import type { ActionResult } from "@/server/action";
import { createCustomer, deleteCustomer, updateCustomer } from "@/server/actions/crm";

export type CustomerFormValues = {
  id: string;
  name: string;
  contactName: string | null;
  contactEmail: string | null;
  phone: string | null;
  notes: string | null;
};

function CustomerFormDialog({ customer, onClose }: { customer?: CustomerFormValues; onClose: () => void }) {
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
      if (customer) r = await updateCustomer({ ...input, customerId: customer.id });
      else r = await createCustomer(input);
      if (!r.ok) return setError({ message: r.error.message, fe: r.error.fieldErrors ?? {} });
      toast.success(customer ? "Customer updated" : "Customer created");
      onClose();
      if (!customer && "id" in r.data) router.push(`/customers/${r.data.id}`);
      else router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form className="grid gap-4" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{customer ? "Edit customer" : "New customer"}</DialogTitle>
            <DialogDescription>{customer ? "Update this customer's details." : "Add a company you work with."}</DialogDescription>
          </DialogHeader>
          <FormError message={formError} />
          <FormField id="name" label="Company name" defaultValue={customer?.name} maxLength={200} autoFocus required error={fe.name?.[0]} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="contactName" label="Contact name" defaultValue={customer?.contactName ?? ""} maxLength={200} error={fe.contactName?.[0]} />
            <FormField id="phone" label="Phone" type="tel" defaultValue={customer?.phone ?? ""} maxLength={50} error={fe.phone?.[0]} />
          </div>
          <FormField id="contactEmail" label="Contact email" type="email" defaultValue={customer?.contactEmail ?? ""} error={fe.contactEmail?.[0]} />
          <div className="space-y-1.5">
            <Label htmlFor="notes">Notes</Label>
            <Textarea id="notes" name="notes" defaultValue={customer?.notes ?? ""} maxLength={5000} rows={3} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />} {customer ? "Save changes" : "Create customer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewCustomerButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon /> New customer
      </Button>
      {open && <CustomerFormDialog key="new-customer" onClose={() => setOpen(false)} />}
    </>
  );
}

/** Edit and delete controls; only rendered by the server for roles with crm.write. */
export function CustomerActions({ customer }: { customer: CustomerFormValues }) {
  const router = useRouter();
  const { pending, run } = useRunAction();
  const [dlg, setDlg] = useState<"edit" | "delete" | null>(null);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setDlg("edit")} aria-label={`Edit ${customer.name}`}>
        <PencilIcon /> Edit
      </Button>
      <Button variant="outline" size="sm" onClick={() => setDlg("delete")} aria-label={`Delete ${customer.name}`}>
        <Trash2Icon /> Delete
      </Button>
      {dlg === "edit" && <CustomerFormDialog key={`edit-${customer.id}`} customer={customer} onClose={() => setDlg(null)} />}
      <ConfirmDialog
        key={`delete-${customer.id}`}
        open={dlg === "delete"}
        onOpenChange={(o) => !o && setDlg(null)}
        title={`Delete ${customer.name}?`}
        description="This permanently deletes the customer and all of its deals. Linked projects are kept without a customer. This can't be undone."
        confirmLabel="Delete customer"
        pending={pending}
        onConfirm={() =>
          run(() => deleteCustomer({ customerId: customer.id }), {
            success: "Customer deleted",
            onOk: () => {
              setDlg(null);
              router.push("/customers");
            },
          })
        }
      />
    </>
  );
}
