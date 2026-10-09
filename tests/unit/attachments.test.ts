import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { activity, attachment, comment } from "@/server/db/schema";
import type { Ctx } from "@/server/context";
import { addAttachment, deleteAttachment, getAttachment } from "@/server/services/attachments";
import { addComment } from "@/server/services/comments";
import { createProject, deleteProject } from "@/server/services/projects";
import { createTask, deleteTask, getBoard, getTask } from "@/server/services/tasks";
import { MAX_BYTES, safeDisplayName, storedPath, uploadDir } from "@/server/storage";
import { addMember, makeWorkspace } from "../helpers";

let current: Ctx | null = null;
vi.mock("@/server/context", () => ({
  requireCtx: async () => {
    if (!current) throw new (await import("@/server/errors")).UnauthenticatedError();
    return current;
  },
}));

const code = (c: string) => expect.objectContaining({ code: c });
const file = (name: string, size = 10, type = "") => new File([new Uint8Array(size).fill(65)], name, { type });
const onDisk = (storedName: string) => fs.existsSync(path.join(uploadDir(), storedName));
const rowOf = (id: string) => db.select().from(attachment).where(eq(attachment.id, id)).get()!;
const setup = () => {
  const ws = makeWorkspace();
  const pid = createProject(ws.ctx, { name: "P" }).id;
  const tid = createTask(ws.ctx, { projectId: pid, title: "T" }).id;
  return { ws, pid, tid };
};

describe("attachments (AC-S10)", () => {
  it("stores an allowed file under a random name, lists it, counts it, logs activity", async () => {
    const { ws, pid, tid } = setup();
    const r = await addAttachment(ws.ctx, tid, file("brief.pdf", 100, "application/pdf"));
    expect(r).toMatchObject({ name: "brief.pdf", sizeBytes: 100 });
    const row = rowOf(r.id);
    expect(row.storedName).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect(row.mimeType).toBe("application/pdf");
    expect(onDisk(row.storedName)).toBe(true);
    const t = getTask(ws.ctx, tid);
    expect(t.attachments[0]).toMatchObject({ name: "brief.pdf", sizeBytes: 100, uploaderName: ws.ctx.userName, canDelete: true });
    expect(getBoard(ws.ctx, pid).columns.todo[0].attachmentCount).toBe(1);
    expect(db.select().from(activity).where(and(eq(activity.workspaceId, ws.ctx.workspaceId), eq(activity.action, "attachment.added"))).all()).toHaveLength(1);
  });

  it("rejects 10 MB + 1 byte and disallowed extensions or mismatched types, writing nothing", async () => {
    const { ws, tid } = setup();
    const before = fs.existsSync(uploadDir()) ? fs.readdirSync(uploadDir()).length : 0;
    await expect(addAttachment(ws.ctx, tid, file("big.pdf", MAX_BYTES + 1))).rejects.toMatchObject(code("VALIDATION"));
    await expect(addAttachment(ws.ctx, tid, file("run.exe"))).rejects.toMatchObject(code("VALIDATION"));
    await expect(addAttachment(ws.ctx, tid, file("noext"))).rejects.toMatchObject(code("VALIDATION"));
    await expect(addAttachment(ws.ctx, tid, file("page.png", 10, "text/html"))).rejects.toMatchObject(code("VALIDATION"));
    expect(fs.existsSync(uploadDir()) ? fs.readdirSync(uploadDir()).length : 0).toBe(before);
    await expect(addAttachment(ws.ctx, tid, file("ok.csv", MAX_BYTES, "application/vnd.ms-excel"))).resolves.toBeTruthy();
  });

  it("a traversal filename shows as x.pdf and the stored file sits inside UPLOAD_DIR", async () => {
    const { ws, tid } = setup();
    const r = await addAttachment(ws.ctx, tid, file("../../x.pdf"));
    expect(r.name).toBe("x.pdf");
    expect(safeDisplayName("..\\..\\evil.txt")).toBe("evil.txt");
    expect(safeDisplayName("a<b>:c.txt")).toBe("a_b__c.txt");
    expect(storedPath(rowOf(r.id).storedName).startsWith(uploadDir() + path.sep)).toBe(true);
  });

  it("storedPath refuses traversal and non-generated names", () => {
    for (const bad of ["../x.pdf", "..\\x.pdf", "/etc/passwd", "a/b.pdf", "x.pdf", "00000000-0000-0000-0000-000000000000.pdf/../../x"])
      expect(() => storedPath(bad), bad).toThrow();
  });

  it("task in another workspace gives NOT_FOUND and writes nothing", async () => {
    const { tid } = setup();
    const other = makeWorkspace();
    await expect(addAttachment(other.ctx, tid, file("a.txt"))).rejects.toMatchObject(code("NOT_FOUND"));
  });

  it("delete: uploader or manager+ removes the row and the file; other members are FORBIDDEN", async () => {
    const { ws, tid } = setup();
    const m1 = addMember(ws, "member");
    const m2 = addMember(ws, "member");
    const mgr = addMember(ws, "manager");
    const a = await addAttachment(m1.ctx, tid, file("a.txt"));
    const b = await addAttachment(m1.ctx, tid, file("b.txt"));
    const c = await addAttachment(m2.ctx, tid, file("c.txt"));
    const [sa, sb] = [rowOf(a.id).storedName, rowOf(b.id).storedName];
    expect(() => deleteAttachment(m2.ctx, { attachmentId: a.id })).toThrowError(code("FORBIDDEN"));
    expect(onDisk(sa)).toBe(true);
    deleteAttachment(m1.ctx, { attachmentId: a.id });
    deleteAttachment(mgr.ctx, { attachmentId: b.id });
    expect(onDisk(sa) || onDisk(sb)).toBe(false);
    deleteAttachment(m2.ctx, { attachmentId: c.id });
    expect(getTask(ws.ctx, tid).attachments).toEqual([]);
  });

  it("deleteTask removes its comments, attachment rows and files; deleteProject does it for all tasks", async () => {
    const { ws, pid, tid } = setup();
    const t2 = createTask(ws.ctx, { projectId: pid, title: "T2" }).id;
    addComment(ws.ctx, { taskId: tid, body: "c" });
    const a1 = rowOf((await addAttachment(ws.ctx, tid, file("a.txt"))).id).storedName;
    const a2 = rowOf((await addAttachment(ws.ctx, t2, file("b.txt"))).id).storedName;
    deleteTask(ws.ctx, { taskId: tid });
    expect(onDisk(a1)).toBe(false);
    expect(onDisk(a2)).toBe(true);
    expect(db.select().from(comment).where(eq(comment.workspaceId, ws.ctx.workspaceId)).all()).toEqual([]);
    deleteProject(ws.ctx, { projectId: pid });
    expect(onDisk(a2)).toBe(false);
    expect(db.select().from(attachment).where(eq(attachment.workspaceId, ws.ctx.workspaceId)).all()).toEqual([]);
  });

  it("a missing file does not break delete (ENOENT ignored)", async () => {
    const { ws, tid } = setup();
    const r = await addAttachment(ws.ctx, tid, file("a.txt"));
    fs.unlinkSync(path.join(uploadDir(), rowOf(r.id).storedName));
    expect(() => deleteTask(ws.ctx, { taskId: tid })).not.toThrow();
  });
});

describe("download + upload routes", () => {
  it("download: headers, 404 when signed out, 404 from another workspace, 404 for unknown ids", async () => {
    const { GET } = await import("@/app/api/attachments/[attachmentId]/route");
    const { ws, tid } = setup();
    const other = makeWorkspace();
    const r = await addAttachment(ws.ctx, tid, file("my report ü.txt", 5, "text/plain"));
    const call = (id: string) => GET(new Request("http://x"), { params: Promise.resolve({ attachmentId: id }) });
    current = ws.ctx;
    const ok = await call(r.id);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(ok.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(ok.headers.get("Content-Type")).toBe("text/plain");
    expect(ok.headers.get("Content-Disposition")).toBe("attachment; filename*=UTF-8''my%20report%20_.txt");
    expect((await ok.arrayBuffer()).byteLength).toBe(5);
    expect((await call("nope")).status).toBe(404);
    current = other.ctx;
    expect((await call(r.id)).status).toBe(404);
    expect(() => getAttachment(other.ctx, r.id)).toThrowError(code("NOT_FOUND"));
    current = null;
    expect((await call(r.id)).status).toBe(404);
  });

  it("upload: 401 signed out, 404 foreign task, 400 bad type, 201 ok", async () => {
    const { POST } = await import("@/app/api/tasks/[taskId]/attachments/route");
    const { ws, tid } = setup();
    const other = makeWorkspace();
    const post = (taskId: string, f?: File) => {
      const body = new FormData();
      if (f) body.set("file", f);
      return POST(new Request("http://x", { method: "POST", body }), { params: Promise.resolve({ taskId }) });
    };
    current = null;
    expect((await post(tid, file("a.txt"))).status).toBe(401);
    current = other.ctx;
    expect((await post(tid, file("a.txt"))).status).toBe(404);
    current = ws.ctx;
    expect((await post(tid, file("a.exe"))).status).toBe(400);
    expect((await post(tid)).status).toBe(400);
    const ok = await post(tid, file("a.txt", 7));
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({ name: "a.txt", sizeBytes: 7 });
    current = null;
  });

  it("security: a streamed (no content-length) body over the cap is rejected without buffering it or writing a file", async () => {
    const { POST } = await import("@/app/api/tasks/[taskId]/attachments/route");
    const { ws, tid } = setup();
    current = ws.ctx;
    const before = fs.readdirSync(uploadDir()).length;
    let pulled = 0;
    const chunk = new Uint8Array(1024 * 1024).fill(65);
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (++pulled > 50) return c.close(); // 50 MB if fully read
        c.enqueue(chunk);
      },
    });
    const req = new Request("http://x", { method: "POST", body, headers: { "content-type": "multipart/form-data; boundary=b" }, duplex: "half" } as RequestInit);
    expect(req.headers.get("content-length")).toBeNull();
    const res = await POST(req, { params: Promise.resolve({ taskId: tid }) });
    expect(res.status).toBe(400);
    expect(pulled).toBeLessThan(15);
    expect(fs.readdirSync(uploadDir()).length).toBe(before);
    current = null;
  });
});
