import { AlertTriangleIcon, ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/app/user-avatar";
import { describeActivity } from "@/lib/activity-text";
import { formatDate, formatMoney, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Dashboard } from "@/server/services/dashboard";
import { RevenueChart, StatusDonut } from "./charts";
import { STATUS_META } from "./status-meta";

const viewAll = "text-xs font-medium text-primary hover:underline";

export function Widget({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("surface flex min-w-0 flex-col gap-5 p-5", className)} aria-label={title}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

const AT_RISK_SHOWN = 5;

const MiniEmpty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>
);

function DeltaChip({ pct }: { pct: number | null }) {
  if (pct === null)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
        <MinusIcon className="size-3" aria-hidden /> n/a
      </span>
    );
  const up = pct >= 0;
  const Icon = up ? ArrowUpRightIcon : ArrowDownRightIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
        up
          ? "bg-success/15 text-success"
          : "bg-destructive/10 text-destructive",
      )}
    >
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{up ? "Up" : "Down"} </span>
      {up ? "+" : "-"}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

/** Tiny decorative trend line; the real figures live in the revenue chart's sr-only table. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - (v / max) * 26}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-full text-primary" aria-hidden>
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Kpi({ label, value, footer, tone }: { label: string; value: string; footer: ReactNode; tone?: "danger" }) {
  return (
    <div className="surface flex min-w-0 flex-col gap-3 p-5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "truncate text-[1.75rem] leading-9 font-semibold tabular-nums",
          tone === "danger" && "text-destructive",
        )}
        title={value}
      >
        {value}
      </p>
      <div className="mt-auto min-h-8 text-xs text-muted-foreground">{footer}</div>
    </div>
  );
}

export function KpiRow({ d }: { d: Dashboard }) {
  const r = d.revenue;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi
        label="Revenue this month"
        value={formatMoney(r.thisMonthCents)}
        footer={
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <DeltaChip pct={r.changePct} /> <span>vs last month</span>
            </div>
            <Sparkline values={r.series.map((s) => s.cents)} />
          </div>
        }
      />
      <Kpi label="Open pipeline" value={formatMoney(r.pipelineCents)} footer="Lead, qualified and proposal deals" />
      <Kpi
        label="Open tasks"
        value={String(d.tasks.open)}
        footer={`${d.tasks.completed7d} completed in the last 7 days`}
      />
      <Kpi
        label="Overdue tasks"
        value={String(d.tasks.overdue)}
        tone={d.tasks.overdue > 0 ? "danger" : undefined}
        footer={d.tasks.overdue > 0 ? "Needs attention" : "Nothing overdue"}
      />
    </div>
  );
}

export function RevenueWidget({ d, className }: { d: Dashboard; className?: string }) {
  return (
    <Widget title="Revenue" description="Won deals, last 12 months" className={className}>
      <RevenueChart series={d.revenue.series} />
    </Widget>
  );
}

const COLUMN_META = {
  todo: { label: "To do", bar: "bg-chart-2" },
  in_progress: { label: "In progress", bar: "bg-chart-1" },
  blocked: { label: "Blocked", bar: "bg-chart-5" },
  done: { label: "Done", bar: "bg-chart-3" },
} as const;

export function TasksWidget({ d, className }: { d: Dashboard; className?: string }) {
  const total = d.tasks.byColumn.reduce((n, c) => n + c.count, 0);
  return (
    <Widget title="Tasks" description="By column" className={className}>
      {total === 0 ? (
        <MiniEmpty>No tasks yet.</MiniEmpty>
      ) : (
        <>
          <div
            className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={`${total} tasks by column`}
          >
            {d.tasks.byColumn.map((c) => (
              <span key={c.status} className={COLUMN_META[c.status].bar} style={{ width: `${(c.count / total) * 100}%` }} />
            ))}
          </div>
          <ul className="space-y-2.5 text-sm">
            {d.tasks.byColumn.map((c) => (
              <li key={c.status} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span className={cn("size-2 rounded-full", COLUMN_META[c.status].bar)} aria-hidden />
                  {COLUMN_META[c.status].label}
                </span>
                <span className="font-medium tabular-nums">{c.count}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-auto grid grid-cols-2 gap-3 border-t pt-4 text-xs text-muted-foreground">
            <div>
              <dt>Overdue</dt>
              <dd className={cn("text-lg font-semibold tabular-nums", d.tasks.overdue > 0 ? "text-destructive" : "text-foreground")}>
                {d.tasks.overdue}
              </dd>
            </div>
            <div>
              <dt>Done, 7 days</dt>
              <dd className="text-lg font-semibold text-foreground tabular-nums">{d.tasks.completed7d}</dd>
            </div>
          </dl>
        </>
      )}
    </Widget>
  );
}

const pct = (n: number | null) => (n === null ? "n/a" : `${n}%`);

export function TeamWidget({ d, className }: { d: Dashboard; className?: string }) {
  return (
    <Widget title="Team performance" description="On-time completion, last 30 days" className={className}>
      {d.teams.length === 0 ? (
        <MiniEmpty>No teams yet. Create a team to see performance.</MiniEmpty>
      ) : (
        <div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th scope="col" className="pb-2 font-medium">Team</th>
                <th scope="col" className="pb-2 font-medium">On time</th>
                <th scope="col" className="pb-2 text-right font-medium">Completed</th>
                <th scope="col" className="pb-2 text-right font-medium">Open overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {d.teams.map((t) => (
                <tr key={t.teamId}>
                  <th scope="row" className="max-w-40 truncate py-2.5 pr-3 text-left font-medium" title={t.name}>
                    {t.name}
                  </th>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2">
                      <div className="hidden h-1.5 w-20 overflow-hidden sm:block rounded-full bg-muted" aria-hidden>
                        <div className="h-full rounded-full bg-chart-3" style={{ width: `${t.onTimePct ?? 0}%` }} />
                      </div>
                      <span className="w-10 tabular-nums">{pct(t.onTimePct)}</span>
                    </div>
                  </td>
                  <td className="py-2.5 text-right tabular-nums">{t.completed30d}</td>
                  <td className={cn("py-2.5 text-right tabular-nums", t.overdueOpen > 0 && "text-destructive")}>
                    {t.overdueOpen}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Widget>
  );
}

export function CustomersWidget({ d, className }: { d: Dashboard; className?: string }) {
  const c = d.customers;
  return (
    <Widget
      title="Customers"
      className={className}
      action={<Link href="/customers" className={viewAll}>View all</Link>}
    >
      {c.total === 0 ? (
        <MiniEmpty>
          No customers yet. <Link href="/customers" className="font-medium text-primary hover:underline">Add a customer</Link>
        </MiniEmpty>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-xs text-muted-foreground">Total</dt>
              <dd className="text-2xl font-semibold tabular-nums">{c.total}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">New this month</dt>
              <dd className="text-2xl font-semibold tabular-nums">{c.newThisMonth}</dd>
            </div>
          </dl>
          <div>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">Top customers by revenue</h3>
            {c.top.length === 0 ? (
              <p className="text-sm text-muted-foreground">No won deals yet.</p>
            ) : (
              <ol className="divide-y text-sm">
                {c.top.map((t, i) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="w-4 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                      <Link href={`/customers/${t.id}`} className="truncate font-medium hover:underline" title={t.name}>
                        {t.name}
                      </Link>
                    </span>
                    <span className="shrink-0 tabular-nums">{formatMoney(t.wonCents)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </Widget>
  );
}

export function ProjectsWidget({ d, className }: { d: Dashboard; className?: string }) {
  const p = d.projects;
  return (
    <Widget
      title="Project status"
      className={className}
      action={<Link href="/projects" className={viewAll}>View all</Link>}
    >
      {p.total === 0 ? (
        <MiniEmpty>
          No projects yet. <Link href="/projects" className="font-medium text-primary hover:underline">Create your first project</Link>
        </MiniEmpty>
      ) : (
        <>
          <div className="flex flex-col items-center gap-6 sm:flex-row">
            <StatusDonut byStatus={p.byStatus} total={p.total} />
            <ul className="w-full space-y-2.5 text-sm">
              {p.byStatus.map((s) => (
                <li key={s.status} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <span className={cn("size-2 rounded-full", STATUS_META[s.status].dot)} aria-hidden />
                    {STATUS_META[s.status].label}
                  </span>
                  <span className="font-medium tabular-nums">{s.count}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <AlertTriangleIcon className="size-3.5" aria-hidden /> At risk ({p.atRisk.length})
            </h3>
            {p.atRisk.length === 0 ? (
              <p className="text-sm text-muted-foreground">No projects at risk. Nice.</p>
            ) : (
              <ul className="divide-y text-sm">
                {p.atRisk.slice(0, AT_RISK_SHOWN).map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/projects/${r.id}`}
                      className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 hover:bg-muted"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium" title={r.name}>{r.name}</span>
                        <span className="line-clamp-2 text-xs text-muted-foreground">
                          {[
                            r.daysOverdue > 0 && `${r.daysOverdue}d overdue`,
                            r.overdueTasks > 0 && `${r.overdueTasks} overdue task${r.overdueTasks === 1 ? "" : "s"}`,
                            r.blocked > 0 && `${r.blocked} blocked`,
                            r.dueDate && `due ${formatDate(r.dueDate)}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.pctDone}% done</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {p.atRisk.length > AT_RISK_SHOWN && (
              <Link href="/projects" className={cn(viewAll, "mt-2 inline-block")}>
                View all projects ({p.atRisk.length} at risk)
              </Link>
            )}
          </div>
        </>
      )}
    </Widget>
  );
}

export function ActivityWidget({ d, className }: { d: Dashboard; className?: string }) {
  return (
    <Widget
      title="Recent activity"
      className={className}
      action={<Link href="/activity" className={viewAll}>View all</Link>}
    >
      {d.activity.length === 0 ? (
        <MiniEmpty>Nothing has happened yet.</MiniEmpty>
      ) : (
        <ol className="space-y-3.5">
          {d.activity.map((a) => {
            const [verb, tail] = describeActivity(a.action, a.meta);
            return (
            <li key={a.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 text-sm">
              <UserAvatar name={a.actorName} />
              <p className="min-w-0 flex-1">
                <span className="font-medium">{a.actorName}</span>{" "}
                <span className="text-muted-foreground">
                  {verb}
                </span>{" "}
                <span className="font-medium break-words">{a.itemName}</span>
                <span className="text-muted-foreground">{tail}</span>
              </p>
              <time className="basis-full pl-9 text-xs sm:basis-auto sm:shrink-0 sm:pl-0 text-muted-foreground" dateTime={new Date(a.createdAt).toISOString()}>
                {relativeTime(new Date(a.createdAt).getTime())}
              </time>
            </li>
            );
          })}
        </ol>
      )}
    </Widget>
  );
}
