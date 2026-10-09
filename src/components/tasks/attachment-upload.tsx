"use client";

import { PaperclipIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkUpload } from "@/lib/upload";

/** XHR (not fetch) because only XHR reports upload progress. Resolves to an error message, or null on success. */
function send(taskId: string, file: File, onProgress: (pct: number) => void) {
  return new Promise<string | null>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/tasks/${taskId}/attachments`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => resolve("Upload failed. Check your connection and try again.");
    xhr.onload = () => {
      if (xhr.status === 201) return resolve(null);
      try {
        resolve(JSON.parse(xhr.responseText).error.message);
      } catch {
        resolve("Upload failed. Please try again.");
      }
    };
    const body = new FormData();
    body.append("file", file);
    xhr.send(body);
  });
}

export function AttachmentUpload({ taskId }: { taskId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string>();

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(undefined);
    const bad = checkUpload(file);
    if (bad) {
      setError(bad);
      if (input.current) input.current.value = "";
      return;
    }
    setProgress(0);
    const err = await send(taskId, file, setProgress);
    setProgress(null);
    if (input.current) input.current.value = "";
    if (err) return setError(err);
    toast.success("File uploaded");
    router.refresh();
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor="attachment-file">
        <PaperclipIcon className="size-3.5" /> Attach a file
      </Label>
      <Input
        id="attachment-file"
        ref={input}
        type="file"
        className="h-10"
        onChange={onPick}
        disabled={progress !== null}
        accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx"
      />
      <p className="text-xs text-muted-foreground">Images, PDF, TXT, CSV, DOCX or XLSX, up to 10 MB.</p>
      {progress !== null && (
        <div className="flex items-center gap-2 text-xs" role="status">
          <progress className="h-2 flex-1 accent-primary" value={progress} max={100} aria-label="Upload progress" />
          <span className="tabular-nums">{progress}%</span>
        </div>
      )}
      <FormError message={error} />
    </div>
  );
}
