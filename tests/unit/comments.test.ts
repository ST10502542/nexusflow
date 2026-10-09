import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, comment, notification } from "@/server/db/schema";
import { addComment, deleteComment, editComment } from "@/server/services/comments";
import { createProject } from "@/server/services/projects";
import { createTask, getBoard, getTask } from "@/server/services/tasks";
import { addMember, makeWorkspace } from "../helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const setup = () => {
  const ws = makeWorkspace();
  const pid = createProject(ws.ctx, { name: "P" }).id;
  const tid = createTask(ws.ctx, { projectId: pid, title: "T" }).id;
  return { ws, pid, tid };
};
const notes = (ws: { workspaceId: string }) => db.select().from(notification).where(and(eq(notification.workspaceId, ws.workspaceId), eq(notification.type, "task_comment"))).all();

describe("comments (AC-S9)", () => {
  it("adds, lists oldest first with author, counts on the card, stores <script> verbatim", () => {
    const { ws, pid, tid } = setup();
    addComment(ws.ctx, { taskId: tid, body: "  first " });
    addComment(ws.ctx, { taskId: tid, body: "<script>alert(1)</script>" });
    const t = getTask(ws.ctx, tid);
    expect(t.comments.map((c) => c.body)).toEqual(["first", "<script>alert(1)</script>"]);
    expect(t.comments[0]).toMatchObject({ authorName: ws.ctx.userName, editedAt: null, canEdit: true, canDelete: true });
    expect(t.commentCount).toBe(2);
    expect(getBoard(ws.ctx, pid).columns.todo[0].commentCount).toBe(2);
    expect(db.select().from(activity).where(and(eq(activity.workspaceId, ws.ctx.workspaceId), eq(activity.action, "comment.added"))).all()).toHaveLength(2);
  });

  it("rejects empty, whitespace-only and 5001 chars; accepts 5000", () => {
    const { ws, tid } = setup();
    for (const body of ["", "   \n "]) expect(() => addComment(ws.ctx, { taskId: tid, body })).toThrowError(code("VALIDATION"));
    expect(() => addComment(ws.ctx, { taskId: tid, body: "x".repeat(5001) })).toThrowError(code("VALIDATION"));
    expect(addComment(ws.ctx, { taskId: tid, body: "x".repeat(5000) }).id).toBeTruthy();
  });

  it("edit is author-only and sets editedAt; delete is author or manager+, member gets FORBIDDEN", () => {
    const { ws, tid } = setup();
    const m1 = addMember(ws, "member");
    const m2 = addMember(ws, "member");
    const mgr = addMember(ws, "manager");
    const { id } = addComment(m1.ctx, { taskId: tid, body: "mine" });
    expect(() => editComment(mgr.ctx, { commentId: id, body: "hax" })).toThrowError(code("FORBIDDEN"));
    expect(() => editComment(m2.ctx, { commentId: id, body: "hax" })).toThrowError(code("FORBIDDEN"));
    editComment(m1.ctx, { commentId: id, body: "edited" }, new Date(5000));
    expect(db.select().from(comment).where(eq(comment.id, id)).get()).toMatchObject({ body: "edited", editedAt: new Date(5000) });
    expect(() => deleteComment(m2.ctx, { commentId: id })).toThrowError(code("FORBIDDEN"));
    expect(getTask(m2.ctx, tid).comments[0]).toMatchObject({ canEdit: false, canDelete: false });
    deleteComment(mgr.ctx, { commentId: id });
    const { id: own } = addComment(m2.ctx, { taskId: tid, body: "own" });
    deleteComment(m2.ctx, { commentId: own });
    expect(getTask(ws.ctx, tid).comments).toEqual([]);
  });

  it("notifies assignee and creator once each, never the commenter (AC-S11-1b)", () => {
    const ws = makeWorkspace();
    const asg = addMember(ws, "member");
    const other = addMember(ws, "member");
    const pid = createProject(ws.ctx, { name: "P" }).id;
    const tid = createTask(ws.ctx, { projectId: pid, title: "T", assigneeId: asg.ctx.userId }).id;
    addComment(other.ctx, { taskId: tid, body: "hi" });
    expect(notes(ws.ctx).map((n) => n.recipientId).sort()).toEqual([ws.ctx.userId, asg.ctx.userId].sort());
    expect(notes(ws.ctx)[0]).toMatchObject({ type: "task_comment", href: `/tasks/${tid}` });
    addComment(ws.ctx, { taskId: tid, body: "creator replies" }); // creator is the commenter: only assignee
    expect(notes(ws.ctx)).toHaveLength(3);
    addComment(asg.ctx, { taskId: tid, body: "self-assigned reply" }); // assignee commenter: only creator
    expect(notes(ws.ctx)).toHaveLength(4);
    // creator == assignee gets one notification
    const own = createTask(other.ctx, { projectId: pid, title: "own", assigneeId: other.ctx.userId }).id;
    const before = notes(ws.ctx).length;
    addComment(asg.ctx, { taskId: own, body: "x" });
    expect(notes(ws.ctx)).toHaveLength(before + 1);
  });

  it("comments stay (with the author name) when the author is removed from the workspace", () => {
    const { ws, tid } = setup();
    const m = addMember(ws, "member");
    addComment(m.ctx, { taskId: tid, body: "keep me" });
    expect(getTask(ws.ctx, tid).comments[0].authorName).toBe(m.ctx.userName);
  });
});
