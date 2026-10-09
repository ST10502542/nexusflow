import { NextResponse } from "next/server";
import { requireCtx } from "@/server/context";
import { AppError } from "@/server/errors";
import { addAttachment, assertTaskInWorkspace } from "@/server/services/attachments";
import { MAX_BYTES, UPLOAD_ERROR } from "@/server/storage";

export const dynamic = "force-dynamic";

const STATUS = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION: 400, CONFLICT: 409, RATE_LIMITED: 429 } as const;
const fail = (code: string, message: string, status: number) => NextResponse.json({ error: { code, message } }, { status });
const LIMIT = MAX_BYTES + 64 * 1024; // file + multipart overhead

/** Reads at most LIMIT bytes (chunked bodies have no content-length to trust); null when over the cap or not multipart. */
async function cappedFormData(req: Request) {
  if (!req.body) return null;
  const chunks: Uint8Array[] = [];
  let n = 0;
  for await (const c of req.body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += c.byteLength) > LIMIT) return null; // leaving the loop cancels the stream
    chunks.push(c);
  }
  return new Response(Buffer.concat(chunks), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData().catch(() => null);
}

export async function POST(req: Request, { params }: { params: Promise<{ taskId: string }> }) {
  try {
    const ctx = await requireCtx();
    // Cheap early reject; the service re-checks the real size.
    if (Number(req.headers.get("content-length") ?? 0) > LIMIT) return fail("VALIDATION", UPLOAD_ERROR, 400);
    const { taskId } = await params;
    assertTaskInWorkspace(ctx, taskId); // reject unknown / foreign tasks before buffering the body
    const file = (await cappedFormData(req))?.get("file");
    if (!(file instanceof File)) return fail("VALIDATION", UPLOAD_ERROR, 400);
    return NextResponse.json(await addAttachment(ctx, taskId, file), { status: 201 });
  } catch (e) {
    if (e instanceof AppError) return fail(e.code, e.message, STATUS[e.code]);
    console.error("[api/attachments] unexpected error:", e instanceof Error ? e.name : typeof e);
    return fail("INTERNAL", "Something went wrong. Please try again.", 500);
  }
}
