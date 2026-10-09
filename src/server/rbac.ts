import { AppError, forbidden } from "./errors";
import { DEMO_SLUG } from "./seed/constants";

export const ROLES = ["owner", "admin", "manager", "member"] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | "team.manage"
  | "project.write"
  | "task.deleteAny"
  | "crm.write"
  | "comment.deleteAny"
  | "attachment.deleteAny"
  | "invite.manage"
  | "member.manage";

const ADMINS: Role[] = ["owner", "admin"];
const MANAGERS: Role[] = ["owner", "admin", "manager"];

const MATRIX: Record<Permission, Role[]> = {
  "team.manage": ADMINS,
  "invite.manage": ADMINS,
  "member.manage": ADMINS,
  "project.write": MANAGERS,
  "task.deleteAny": MANAGERS,
  "crm.write": MANAGERS,
  "comment.deleteAny": MANAGERS,
  "attachment.deleteAny": MANAGERS,
};

export const can = (role: Role, perm: Permission) => MATRIX[perm].includes(role);

export function canInviteRole(actor: Role, invite: Role) {
  if (actor === "owner") return invite === "admin" || invite === "manager" || invite === "member";
  if (actor === "admin") return invite === "manager" || invite === "member";
  return false;
}

export function canChangeRole(actor: Role, target: Role, next: Role) {
  if (next === "owner" || target === "owner") return false;
  if (actor === "owner") return true;
  if (actor === "admin") {
    return (target === "manager" || target === "member") && (next === "manager" || next === "member");
  }
  return false;
}

export function canRemove(actor: Role, target: Role) {
  if (target === "owner") return false;
  if (actor === "owner") return true;
  return actor === "admin" && (target === "manager" || target === "member");
}

export function assertCan(ctx: { role: Role }, perm: Permission) {
  if (!can(ctx.role, perm)) throw forbidden();
}

/** The shared demo workspace has a public owner login; member/role/invite changes there are disabled so visitors cannot wreck it. */
export function assertNotDemo(ctx: { workspaceSlug?: string }) {
  if (ctx.workspaceSlug === DEMO_SLUG) throw new AppError("FORBIDDEN", "Disabled in the demo workspace");
}
