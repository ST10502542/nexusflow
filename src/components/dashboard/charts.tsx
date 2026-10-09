"use client";

import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { compactMoney, formatMoney } from "@/lib/format";
import { STATUS_META } from "./status-meta";

const monthLabel = (m: string, long = false) =>
  new Intl.DateTimeFormat("en-US", {
    month: long ? "long" : "short",
    year: long ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${m}-01T00:00:00Z`));

const revenueConfig = { cents: { label: "Revenue", color: "var(--chart-1)" } } satisfies ChartConfig;

export function RevenueChart({ series }: { series: { month: string; cents: number }[] }) {
  const data = series.map((s) => ({ ...s, label: monthLabel(s.month), full: monthLabel(s.month, true) }));
  const total = series.reduce((n, s) => n + s.cents, 0);
  return (
    <figure>
      <ChartContainer config={revenueConfig} className="aspect-auto h-56 w-full sm:h-64">
        <AreaChart data={data} margin={{ left: 0, right: 4, top: 8 }}>
          <defs>
            <linearGradient id="rev-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-cents)" stopOpacity={0.45} />
              <stop offset="100%" stopColor="var(--color-cents)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            interval="preserveStartEnd"
            minTickGap={16}
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickCount={4}
            tickFormatter={(v) => compactMoney(Number(v))}
          />
          <ChartTooltip
            cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
            content={
              <ChartTooltipContent
                labelFormatter={(_, p) => p?.[0]?.payload?.full}
                indicator="line"
                formatter={(v) => <span className="font-medium tabular-nums">{formatMoney(Number(v))}</span>}
              />
            }
          />
          <Area
            dataKey="cents"
            type="monotone"
            stroke="var(--color-cents)"
            strokeWidth={2}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            fill="url(#rev-fill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ChartContainer>
      <figcaption className="sr-only">
        Won revenue by month, last 12 months, {formatMoney(total)} in total.
        <table>
          <caption>Won revenue by month</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Revenue</th>
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.month}>
                <th scope="row">{monthLabel(s.month, true)}</th>
                <td>{formatMoney(s.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}

type Status = keyof typeof STATUS_META;

const statusConfig = Object.fromEntries(
  Object.entries(STATUS_META).map(([k, v]) => [k, { label: v.label, color: v.color }]),
) satisfies ChartConfig;

export function StatusDonut({ byStatus, total }: { byStatus: { status: Status; count: number }[]; total: number }) {
  const shown = byStatus.filter((s) => s.count > 0);
  return (
    <figure className="relative mx-auto size-40 shrink-0">
      <ChartContainer config={statusConfig} className="aspect-square size-40">
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="status" />} />
          <Pie
            data={shown}
            dataKey="count"
            nameKey="status"
            innerRadius={50}
            outerRadius={72}
            paddingAngle={2}
            strokeWidth={0}
            isAnimationActive={false}
          >
            {shown.map((s) => (
              <Cell key={s.status} fill={STATUS_META[s.status].color} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="text-2xl leading-none font-semibold tabular-nums">{total}</div>
          <div className="mt-1 text-xs text-muted-foreground">projects</div>
        </div>
      </div>
      <figcaption className="sr-only">
        Projects by status: {byStatus.map((s) => `${STATUS_META[s.status].label} ${s.count}`).join(", ")}.
      </figcaption>
    </figure>
  );
}
