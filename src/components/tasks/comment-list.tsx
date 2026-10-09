"use client";

import { Loader2Icon, PencilIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useRunAction } from "@/hooks/use-run-action";
import { formatDateTime } from "@/lib/format";
import { deleteComment, editComment } from "@/server/actions/comments";

export type CommentView = {
  id: string;
  body: string;
  authorName: string;
  createdAt: Date;
  editedAt: Date | null;
  canEdit: boolean;
  canDelete: boolean;
};

function CommentItem({ c, tz }: { c: CommentView; tz: string }) {
  const { pending, run } = useRunAction();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.body);
  const [confirm, setConfirm] = useState(false);

  return (
    <li className="flex gap-3">
      <UserAvatar name={c.authorName} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{c.authorName}</span>
          <time className="text-xs text-muted-foreground" dateTime={c.createdAt.toISOString()}>
            {formatDateTime(c.createdAt.getTime(), tz)}
          </time>
          {c.editedAt && (
            <span className="text-xs text-muted-foreground" title={formatDateTime(c.editedAt.getTime(), tz)}>
              (edited)
            </span>
          )}
        </div>
        {editing ? (
          <div className="grid gap-2">
            <Textarea aria-label={`Edit comment by ${c.authorName}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={5000} rows={3} autoFocus />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditing(false);
                  setDraft(c.body);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={pending || !draft.trim()}
                onClick={() => run(() => editComment({ commentId: c.id, body: draft }), { success: "Comment updated", onOk: () => setEditing(false) })}
              >
                {pending && <Loader2Icon className="animate-spin" />} Save
              </Button>
            </div>
          </div>
        ) : (
          // Plain text node only: React escapes it, so stored markup is shown literally.
          <p className="whitespace-pre-wrap break-words text-sm">{c.body}</p>
        )}
        {!editing && (c.canEdit || c.canDelete) && (
          <div className="flex gap-1">
            {c.canEdit && (
              <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit comment by ${c.authorName}`}>
                <PencilIcon /> Edit
              </Button>
            )}
            {c.canDelete && (
              <Button type="button" size="xs" variant="ghost" onClick={() => setConfirm(true)} aria-label={`Delete comment by ${c.authorName}`}>
                <Trash2Icon /> Delete
              </Button>
            )}
          </div>
        )}
      </div>
      <ConfirmDialog
        key={`delete-comment-${c.id}`}
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this comment?"
        description="This permanently deletes the comment. This can't be undone."
        confirmLabel="Delete comment"
        pending={pending}
        onConfirm={() => run(() => deleteComment({ commentId: c.id }), { success: "Comment deleted", onOk: () => setConfirm(false) })}
      />
    </li>
  );
}

export function CommentList({ comments, tz }: { comments: CommentView[]; tz: string }) {
  if (!comments.length) return <p className="text-sm text-muted-foreground">No comments yet. Start the conversation below.</p>;
  return (
    <ul className="space-y-5" aria-label="Comments">
      {comments.map((c) => (
        <CommentItem key={c.id} c={c} tz={tz} />
      ))}
    </ul>
  );
}
