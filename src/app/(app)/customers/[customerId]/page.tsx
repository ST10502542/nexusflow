import { HandCoinsIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { CustomerActions } from "@/components/crm/customer-actions";
import { DealRowActions, NewDealButton } from "@/components/crm/deal-actions";
import { type DealStage, PipelineStrip, StageBadge } from "@/components/crm/deal-stage";
import { StatusBadge } from "@/components/projects/project-badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatMoney } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { AppError } from "@/server/errors";
import { can } from "@/server/rbac";
import { getCustomer } from "@/server/services/customers";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: PageProps<"/customers/[customerId]">) {
  const ctx = await requirePageCtx();
  const { customerId } = await params;
  let c;
  try {
    c = getCustomer(ctx, customerId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const canWrite = can(ctx.role, "crm.write");
  const deals = c.deals.map((d) => ({ ...d, stage: d.stage as DealStage }));
  const facts: [string, string][] = [
    ["Contact", c.contactName ?? "—"],
    ["Email", c.contactEmail ?? "—"],
    ["Phone", c.phone ?? "—"],
  ];

  return (
    <>
      <PageHeader
        title={c.name}
        actions={
          canWrite && (
            <>
              <NewDealButton customerId={c.id} />
              <CustomerActions
                customer={{ id: c.id, name: c.name, contactName: c.contactName, contactEmail: c.contactEmail, phone: c.phone, notes: c.notes }}
              />
            </>
          )
        }
      />
      <section aria-label="Overview" className="surface space-y-5 p-5">
        <dl className="grid gap-4 sm:grid-cols-5">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-sm text-muted-foreground">{k}</dt>
              <dd className="truncate font-medium" title={v}>
                {v}
              </dd>
            </div>
          ))}
          <div>
            <dt className="text-sm text-muted-foreground">Won revenue</dt>
            <dd className="text-lg font-semibold text-success tabular-nums">{formatMoney(c.wonCents)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Open pipeline</dt>
            <dd className="text-lg font-semibold text-violet-600 tabular-nums dark:text-violet-400">{formatMoney(c.pipelineCents)}</dd>
          </div>
        </dl>
        <PipelineStrip deals={deals} />
        {c.notes && <p className="border-t pt-4 text-sm whitespace-pre-wrap text-muted-foreground">{c.notes}</p>}
      </section>

      <section aria-labelledby="deals-h" className="space-y-3">
        <h2 id="deals-h" className="text-lg font-semibold">
          Deals ({deals.length})
        </h2>
        {deals.length === 0 ? (
          <EmptyState
            icon={HandCoinsIcon}
            title="No deals yet"
            description={canWrite ? "Add a deal to start tracking this customer's pipeline." : "No deals have been added for this customer."}
          />
        ) : (
          <div className="surface overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Deal</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead>Close date</TableHead>
                  {canWrite && <TableHead className="w-24 text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {deals.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="max-w-64 truncate font-medium" title={d.title}>
                      {d.title}
                    </TableCell>
                    <TableCell>
                      <StageBadge stage={d.stage} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(d.valueCents)}</TableCell>
                    <TableCell className="whitespace-nowrap">{d.closeDate ? formatDate(d.closeDate) : "—"}</TableCell>
                    {canWrite && (
                      <TableCell>
                        <DealRowActions customerId={c.id} deal={{ id: d.id, title: d.title, valueCents: d.valueCents, stage: d.stage, closeDate: d.closeDate }} />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section aria-labelledby="projects-h" className="space-y-3">
        <h2 id="projects-h" className="text-lg font-semibold">
          Linked projects ({c.projects.length})
        </h2>
        {c.projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects are linked to this customer.</p>
        ) : (
          <ul className="surface divide-y">
            {c.projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <Link href={`/projects/${p.id}`} className="truncate font-medium hover:underline" title={p.name}>
                  {p.name}
                </Link>
                <StatusBadge status={p.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
