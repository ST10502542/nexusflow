import { describe, expect, it } from "vitest";
import { ROLES, assertCan, can, canChangeRole, canInviteRole, canRemove, type Permission } from "@/server/rbac";

// Pure matrix only; "through services" cases land with the services in SLICE-2+.
describe("rbac matrix", () => {
  const admins: Permission[] = ["team.manage", "invite.manage", "member.manage"];
  const managers: Permission[] = ["project.write", "task.deleteAny", "crm.write", "comment.deleteAny", "attachment.deleteAny"];

  it("can()", () => {
    for (const p of admins) {
      expect([can("owner", p), can("admin", p), can("manager", p), can("member", p)]).toEqual([true, true, false, false]);
    }
    for (const p of managers) {
      expect([can("owner", p), can("admin", p), can("manager", p), can("member", p)]).toEqual([true, true, true, false]);
    }
  });

  it("assertCan throws FORBIDDEN", () => {
    expect(() => assertCan({ role: "member" }, "project.write")).toThrowError(expect.objectContaining({ code: "FORBIDDEN" }));
    expect(() => assertCan({ role: "manager" }, "project.write")).not.toThrow();
  });

  it("canInviteRole", () => {
    expect(["admin", "manager", "member"].map((r) => canInviteRole("owner", r as never))).toEqual([true, true, true]);
    expect(["admin", "manager", "member"].map((r) => canInviteRole("admin", r as never))).toEqual([false, true, true]);
    expect(canInviteRole("owner", "owner")).toBe(false);
    expect(canInviteRole("manager", "member")).toBe(false);
    expect(canInviteRole("member", "member")).toBe(false);
  });

  it("canChangeRole", () => {
    expect(canChangeRole("owner", "admin", "manager")).toBe(true);
    expect(canChangeRole("owner", "member", "admin")).toBe(true);
    expect(canChangeRole("owner", "owner", "admin")).toBe(false);
    expect(canChangeRole("owner", "member", "owner")).toBe(false);
    expect(canChangeRole("admin", "member", "manager")).toBe(true);
    expect(canChangeRole("admin", "member", "admin")).toBe(false);
    expect(canChangeRole("admin", "admin", "member")).toBe(false);
    expect(canChangeRole("admin", "owner", "member")).toBe(false);
    expect(canChangeRole("manager", "member", "manager")).toBe(false);
    expect(canChangeRole("member", "member", "manager")).toBe(false);
  });

  it("canRemove: nobody removes the owner", () => {
    for (const actor of ROLES) expect(canRemove(actor, "owner")).toBe(false);
    expect(canRemove("owner", "admin")).toBe(true);
    expect(canRemove("admin", "admin")).toBe(false);
    expect(canRemove("admin", "manager")).toBe(true);
    expect(canRemove("manager", "member")).toBe(false);
    expect(canRemove("member", "member")).toBe(false);
  });
});
