"use client";

import { DownloadIcon, FileIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { useRunAction } from "@/hooks/use-run-action";
import { formatDateTime } from "@/lib/format";
import { formatBytes } from "@/lib/upload";
import { deleteAttachment } from "@/server/actions/attachments";

export type AttachmentView = {
  id: string;
  name: string;
  sizeBytes: number;
  uploaderName: string;
  createdAt: Date;
  canDelete: boolean;
};

function AttachmentRow({ a, tz }: { a: AttachmentView; tz: string }) {
  const { pending, run } = useRunAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={a.name}>
          {a.name}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatBytes(a.sizeBytes)} · {a.uploaderName} · {formatDateTime(a.createdAt.getTime(), tz)}
        </p>
      </div>
      {/* Plain link: the route sends Content-Disposition: attachment, so the browser downloads it. */}
      <a href={`/api/attachments/${a.id}`} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Download ${a.name}`}>
        <DownloadIcon /> Download
      </a>
      {a.canDelete && (
        <Button type="button" variant="outline" size="sm" onClick={() => setConfirm(true)} aria-label={`Delete ${a.name}`}>
          <Trash2Icon /> Delete
        </Button>
      )}
      <ConfirmDialog
        key={`delete-attachment-${a.id}`}
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${a.name}?`}
        description="This permanently deletes the file. This can't be undone."
        confirmLabel="Delete file"
        pending={pending}
        onConfirm={() => run(() => deleteAttachment({ attachmentId: a.id }), { success: "File deleted", onOk: () => setConfirm(false) })}
      />
    </li>
  );
}

export function AttachmentList({ attachments, tz }: { attachments: AttachmentView[]; tz: string }) {
  if (!attachments.length) return <p className="text-sm text-muted-foreground">No attachments yet.</p>;
  return (
    <ul className="divide-y" aria-label="Attachments">
      {attachments.map((a) => (
        <AttachmentRow key={a.id} a={a} tz={tz} />
      ))}
    </ul>
  );
}
