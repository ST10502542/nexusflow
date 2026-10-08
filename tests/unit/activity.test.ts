import { describe, expect, it } from "vitest";
import { tenant } from "@/server/db/tenant";
import * as activityModule from "@/server/services/activity";
import { list, logActivity } from "@/server/services/activity";
import { changeRole, removeMember } from "@/server/services/members";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

describe("activity", () => {
  it("member role change and removal write entries with actor and item names", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    changeRole(ws.ctx, { memberId: memberIdOf(m.ctx.userId), role: "manager" });
    removeMember(ws.ctx, { memberId: memberIdOf(m.ctx.userId) });
    const { items } = list(ws.ctx);
    expect(items.map((i) => i.action)).toEqual(["member.removed", "member.role_changed"]);
    expect(items[1]).toMatchObject({ actorName: ws.ctx.userName, itemName: m.ctx.userName, itemType: "member" });
    expect(JSON.parse(items[1].meta!)).toEqual({ from: "member", to: "manager" });
  });

  it("paginates 25 per page, filters by type and actor", () => {
    const ws = makeWorkspace();
    const other = addMember(ws, "member");
    for (let i = 0; i < 30; i++) {
      logActivity(tenant(ws.ctx), ws.ctx, { action: "member.joined", itemType: "member", itemId: `m${i}`, itemName: `n${i}` });
    }
    logActivity(tenant(ws.ctx), other.ctx, { action: "project.created", itemType: "project", itemId: "p", itemName: "P", projectId: "p" });
    const p1 = list(ws.ctx);
    expect(p1.items).toHaveLength(25);
    expect(p1.hasNext).toBe(true);
    expect(p1.items[0].action).toBe("project.created"); // newest first
    const p2 = list(ws.ctx, { page: 2 });
    expect(p2.items).toHaveLength(6);
    expect(p2.hasNext).toBe(false);
    expect(list(ws.ctx, { itemType: "project" }).items).toHaveLength(1);
    expect(list(ws.ctx, { actorId: other.ctx.userId }).items).toHaveLength(1);
    expect(list(ws.ctx, { projectId: "p" }).items).toHaveLength(1);
  });

  it("is append-only: no update or delete export", () => {
    expect(Object.keys(activityModule).sort()).toEqual(["PAGE_SIZE", "list", "logActivity"]);
  });
});
