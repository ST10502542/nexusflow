import { describe, expect, it } from "vitest";
import { tenant } from "@/server/db/tenant";
import { changeRole } from "@/server/services/members";
import { list, markAllRead, markRead, notify } from "@/server/services/notifications";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

type Ws = ReturnType<typeof makeWorkspace>;
const send = (from: Ws, to: string, text = "hi") =>
  notify(tenant(from.ctx), from.ctx, { recipientId: to, type: "task_assigned", text, href: "/x" });

describe("notifications", () => {
  it("a role change notifies the target with text and link", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    changeRole(ws.ctx, { memberId: memberIdOf(m.ctx.userId), role: "manager" });
    const out = list(m.ctx);
    expect(out.unreadCount).toBe(1);
    expect(out.items[0]).toMatchObject({ type: "role_changed", text: "Your role was changed to Manager", href: "/team", read: false });
    expect(list(ws.ctx).items).toHaveLength(0); // the actor gets nothing
  });

  it("never notifies yourself", () => {
    const ws = makeWorkspace();
    send(ws, ws.ctx.userId);
    expect(list(ws.ctx).items).toHaveLength(0);
  });

  it("returns only the newest 20, newest first", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    for (let i = 1; i <= 25; i++) send(ws, m.ctx.userId, `n${i}`);
    const out = list(m.ctx);
    expect(out.items).toHaveLength(20);
    expect(out.items[0].text).toBe("n25");
    expect(out.unreadCount).toBe(25);
  });

  it("markRead and markAllRead update the unread count", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    send(ws, m.ctx.userId);
    send(ws, m.ctx.userId);
    send(ws, m.ctx.userId);
    markRead(m.ctx, list(m.ctx).items[0].id);
    expect(list(m.ctx).unreadCount).toBe(2);
    markAllRead(m.ctx);
    const out = list(m.ctx);
    expect(out.unreadCount).toBe(0);
    expect(out.items.every((n) => n.read)).toBe(true);
  });

  it("another user's notification is NOT_FOUND and stays unread", () => {
    const ws = makeWorkspace();
    const a = addMember(ws, "member");
    const b = addMember(ws, "member");
    send(ws, a.ctx.userId);
    const id = list(a.ctx).items[0].id;
    expect(() => markRead(b.ctx, id)).toThrowError(expect.objectContaining({ code: "NOT_FOUND" }));
    markAllRead(b.ctx);
    expect(list(a.ctx).unreadCount).toBe(1);
    expect(list(b.ctx).items).toHaveLength(0);
  });
});
