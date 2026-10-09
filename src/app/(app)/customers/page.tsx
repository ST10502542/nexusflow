import { ContactIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { NewCustomerButton } from "@/components/crm/customer-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { can } from "@/server/rbac";
import { listCustomers } from "@/server/services/customers";

export const metadata = { title: "Customers" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const ctx = await requirePageCtx();
  const sp = await searchParams;
  const q = first(sp.q)?.trim() || undefined;
  const customers = listCustomers(ctx, { q });
  const canWrite = can(ctx.role, "crm.write");
  const newButton = canWrite ? <NewCustomerButton /> : undefined;
  const sum = (k: "wonCents" | "pipelineCents") => customers.reduce((n, c) => n + c[k], 0);
  const kpis = [
    { label: q ? "Matching customers" : "Customers", value: String(customers.length), tone: "" },
    { label: "Won revenue", value: formatMoney(sum("wonCents")), tone: "text-emerald-600 dark:text-emerald-400" },
    { label: "Open pipeline", value: formatMoney(sum("pipelineCents")), tone: "text-violet-600 dark:text-violet-400" },
  ];

  return (
    <>
      <PageHeader title="Customers" description="Companies, their deals and the revenue they bring in." actions={newButton} />
      {(customers.length > 0 || q) && (
        <dl className="grid gap-4 sm:grid-cols-3">
          {kpis.map((k) => (
            <div key={k.label} className="surface min-w-0 p-4">
              <dt className="text-sm text-muted-foreground">{k.label}</dt>
              <dd className={`mt-1 truncate text-2xl font-semibold tabular-nums ${k.tone}`}>{k.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <form key={JSON.stringify(sp)} method="get" role="search" className="flex flex-wrap items-end gap-3" aria-label="Search customers">
        <label className="space-y-1.5 text-sm font-medium">
          <span className="block">Search by name</span>
          <Input name="q" type="search" defaultValue={q ?? ""} placeholder="Company name" className="h-9 w-64" />
        </label>
        <Button type="submit" className="h-9">
          Search
        </Button>
        {q && (
          <Link href="/customers" className={buttonVariants({ variant: "ghost", className: "h-9" })}>
            Clear
          </Link>
        )}
      </form>

      {customers.length === 0 ? (
        <EmptyState
          icon={ContactIcon}
          title={q ? "No customers match" : "No customers yet"}
          description={
            q ? "Try a different name." : canWrite ? "Add your first customer to start tracking deals." : "Your managers have not added any customers yet."
          }
          action={q ? undefined : newButton}
        />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead className="text-right">Won revenue</TableHead>
                <TableHead className="text-right">Open pipeline</TableHead>
                <TableHead className="text-right">Projects</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="max-w-64 font-medium">
                    <Link href={`/customers/${c.id}`} className="block truncate hover:underline" title={c.name}>
                      {c.name}
                    </Link>
                  </TableCell>
                  <TableCell>{c.contactName ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(c.wonCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(c.pipelineCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.projectCount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
