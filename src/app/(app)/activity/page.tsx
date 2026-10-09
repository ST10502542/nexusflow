import { ActivityIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { NativeSelect } from "@/components/forms/native-select";
import { Button, buttonVariants } from "@/components/ui/button";
import { describeActivity } from "@/lib/activity-text";
import { formatDateTime } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { ACTIVITY_ITEM_TYPES } from "@/server/db/schema";
import { list } from "@/server/services/activity";
import { listEmployees } from "@/server/services/members";

export const metadata = { title: "Activity" };

type ItemType = (typeof ACTIVITY_ITEM_TYPES)[number];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const ctx = await requirePageCtx();
  const sp = await searchParams;
  const typeParam = first(sp.type);
  const itemType = ACTIVITY_ITEM_TYPES.find((t) => t === typeParam) as ItemType | undefined;
  const people = listEmployees(ctx);
  const actorParam = first(sp.actor);
  const actorId = actorParam && actorParam.length <= 64 ? actorParam : undefined;
  const page = Math.max(1, Math.floor(Number(first(sp.page))) || 1);
  const { items, hasNext } = list(ctx, { itemType, actorId, page });
  // shortcut: removed members only appear in the filter once they show on the current page; add a distinct-actors query if that matters.
  const known = new Set(people.map((p) => p.userId));
  const former = new Map<string, string>();
  for (const a of items) if (!known.has(a.actorId)) former.set(a.actorId, a.actorName);
  if (actorId && !known.has(actorId) && !former.has(actorId)) former.set(actorId, "Former member");

  const href = (p: number) => {
    const q = new URLSearchParams();
    if (itemType) q.set("type", itemType);
    if (actorId) q.set("actor", actorId);
    if (p > 1) q.set("page", String(p));
    return `/activity${q.size ? `?${q}` : ""}`;
  };
  const filtered = !!(itemType || actorId);

  return (
    <>
      <PageHeader title="Activity" description="Everything that happened in your workspace, newest first." />
      <form key={JSON.stringify(sp)} method="get" className="flex flex-wrap items-end gap-3" aria-label="Filter activity">
        <label className="space-y-1.5 text-sm font-medium">
          <span className="block">Type</span>
          <NativeSelect name="type" defaultValue={itemType ?? ""} className="block h-9 min-w-36">
            <option value="">All types</option>
            {ACTIVITY_ITEM_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span className="block">Member</span>
          <NativeSelect name="actor" defaultValue={actorId ?? ""} className="block h-9 min-w-44 normal-case">
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.userId} value={p.userId}>
                {p.name}
              </option>
            ))}
            {[...former].map(([id, name]) => (
              <option key={id} value={id}>
                {name} (removed)
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit" className="h-9">
          Apply
        </Button>
        {filtered && (
          <Link href="/activity" className={buttonVariants({ variant: "ghost", className: "h-9" })}>
            Clear
          </Link>
        )}
      </form>

      {items.length === 0 ? (
        <EmptyState
          icon={ActivityIcon}
          title={filtered || page > 1 ? "No activity matches" : "No activity yet"}
          description={
            filtered || page > 1
              ? "Try a different filter."
              : "Actions like inviting people and changing roles will show up here."
          }
        />
      ) : (
        <ol className="surface divide-y">
          {items.map((a) => {
            const [verb, tail] = describeActivity(a.action, a.meta);
            return (
            <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <p className="min-w-0">
                <span className="font-medium">{a.actorName}</span> {verb}{" "}
                <span className="font-medium break-words">{a.itemName}</span>
                {tail}
              </p>
              <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.createdAt.toISOString()}>
                {formatDateTime(a.createdAt.getTime(), ctx.timezone)}
              </time>
            </li>
            );
          })}
        </ol>
      )}

      {(page > 1 || hasNext) && (
        <nav aria-label="Pagination" className="flex items-center justify-between">
          {page > 1 ? (
            <Link href={href(page - 1)} className={buttonVariants({ variant: "outline" })}>
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground tabular-nums">Page {page}</span>
          {hasNext ? (
            <Link href={href(page + 1)} className={buttonVariants({ variant: "outline" })}>
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
