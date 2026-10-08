"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/action";
import * as invites from "@/server/services/invites";
import * as members from "@/server/services/members";
import * as teams from "@/server/services/teams";

const done = <T>(r: T) => {
  revalidatePath("/team");
  return r;
};
const teamName = z.string().trim().min(1, "Team name is required").max(60);

export const createInvite = defineAction(z.object({ role: z.enum(["admin", "manager", "member"]) }), (ctx, input) =>
  done(invites.createInvite(ctx, input)),
);
export const revokeInvite = defineAction(z.object({ inviteId: z.string() }), (ctx, input) => {
  invites.revokeInvite(ctx, input);
  return done({});
});
export const changeRole = defineAction(
  z.object({ memberId: z.string(), role: z.enum(["admin", "manager", "member"]) }),
  (ctx, input) => {
    members.changeRole(ctx, input);
    return done({});
  },
);
export const removeMember = defineAction(z.object({ memberId: z.string() }), (ctx, input) => {
  members.removeMember(ctx, input);
  return done({});
});
export const createTeam = defineAction(z.object({ name: teamName }), (ctx, input) => done(teams.createTeam(ctx, input)));
export const renameTeam = defineAction(z.object({ teamId: z.string(), name: teamName }), (ctx, input) => {
  teams.renameTeam(ctx, input);
  return done({});
});
export const deleteTeam = defineAction(z.object({ teamId: z.string() }), (ctx, input) => {
  teams.deleteTeam(ctx, input);
  return done({});
});
export const setTeamMembers = defineAction(
  z.object({ teamId: z.string(), userIds: z.array(z.string()).max(500) }),
  (ctx, input) => {
    teams.setTeamMembers(ctx, input);
    return done({});
  },
);
