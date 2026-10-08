import { ActivityIcon, ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { AppError } from "@/server/errors";
import { list } from "@/server/services/activity";
import { getProject } from "@/server/services/projects";

export const metadata = { title: "Project activity" };

const VERBS: Record<string, string> = {
  "project.created": "created",
  "project.updated": "updated",
  "project.status_changed": "changed the status of",
  "project.deleted": "deleted",
};

function tail(action: string, meta: string | null) {
  try {
    const m = meta ? JSON.parse(meta) : {};
    if (action === "project.status_changed" && m.from && m.to) return `, from ${m.from} to ${m.to}`.replaceAll("_", " ");
  } catch {
    // malformed meta: no tail
  }
  return "";
}

export default async function ProjectActivityPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]/activity">) {
  const ctx = await requirePageCtx();
  const { projectId } = await params;
  const sp = await searchParams;
  let name;
  try {
    name = getProject(ctx, projectId).name;
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const raw = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const page = Math.max(1, Math.floor(Number(raw)) || 1);
  const { items, hasNext } = list(ctx, { projectId, page });
  const href = (p: number) => `/projects/${projectId}/activity${p > 1 ? `?page=${p}` : ""}`;

  return (
    <>
      <PageHeader
        title={`${name} activity`}
        description="Everything that happened on this project, newest first."
        actions={
          <Link href={`/projects/${projectId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeftIcon /> Back to project
          </Link>
        }
      />
      {items.length === 0 ? (
        <EmptyState icon={ActivityIcon} title="No activity yet" description="Changes to this project will show up here." />
      ) : (
        <ol className="surface divide-y">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <p className="min-w-0">
                <span className="font-medium">{a.actorName}</span>{" "}
                {VERBS[a.action] ?? a.action.replace(/[._]/g, " ")}{" "}
                <span className="font-medium break-words">{a.itemName}</span>
                {tail(a.action, a.meta)}
              </p>
              <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.createdAt.toISOString()}>
                {formatDateTime(a.createdAt.getTime(), ctx.timezone)}
              </time>
            </li>
          ))}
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
