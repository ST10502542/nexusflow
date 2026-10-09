"use client";

import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { FormError } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRunAction } from "@/hooks/use-run-action";
import { addComment } from "@/server/actions/comments";

export function CommentForm({ taskId }: { taskId: string }) {
  const { pending, run } = useRunAction();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string>();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return setError("Comment can't be empty");
    setError(undefined);
    // run() toasts server errors; the draft is kept so nothing is lost on failure.
    run(() => addComment({ taskId, body }), { success: "Comment posted", onOk: () => setBody("") });
  }

  return (
    <form onSubmit={submit} className="grid gap-2" noValidate aria-label="Add comment">
      <Label htmlFor="comment-body">Add a comment</Label>
      <Textarea
        id="comment-body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={5000}
        rows={3}
        placeholder="Write a comment…"
        aria-invalid={error ? true : undefined}
      />
      <FormError message={error} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />} Post comment
        </Button>
      </div>
    </form>
  );
}
