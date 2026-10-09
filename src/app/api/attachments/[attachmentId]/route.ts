import { requireCtx } from "@/server/context";
import { getAttachment } from "@/server/services/attachments";
import { readStored } from "@/server/storage";

export const dynamic = "force-dynamic";

// Unauthenticated, foreign-workspace, unknown and missing-file cases are all the same 404 (nothing to probe).
const notFound = () => Response.json({ error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });

export async function GET(_req: Request, { params }: { params: Promise<{ attachmentId: string }> }) {
  try {
    const row = getAttachment(await requireCtx(), (await params).attachmentId);
    let bytes: Buffer;
    try {
      bytes = readStored(row.storedName);
    } catch {
      console.error("[api/attachments] row points at a missing file:", row.id); // data inconsistency worth knowing about; client still sees 404
      return notFound();
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": row.mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.originalName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox", // if a browser ever renders it inline, no script runs
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return notFound();
  }
}
