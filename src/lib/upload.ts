// Client-side mirror of src/server/storage.ts limits (that module imports fs). The server stays authoritative.
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_ERROR = "Only images, PDF, TXT, CSV, DOCX and XLSX files up to 10 MB are allowed";
const EXTS = ["png", "jpg", "jpeg", "gif", "webp", "pdf", "txt", "csv", "docx", "xlsx"];

/** Returns an error message, or null when the file looks acceptable. */
export function checkUpload(file: { name: string; size: number }): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  return EXTS.includes(ext) && file.size > 0 && file.size <= MAX_UPLOAD_BYTES ? null : UPLOAD_ERROR;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
