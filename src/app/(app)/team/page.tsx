import { PageHeader } from "@/components/app/page-header";
import { EmployeesTable } from "@/components/team/employees-table";
import { InvitesPanel } from "@/components/team/invites-panel";
import { TeamsPanel } from "@/components/team/teams-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime } from "@/lib/format";
import { requirePageCtx } from "@/server/context";
import { DEMO_SLUG } from "@/server/seed/constants";
import { can, canChangeRole, canInviteRole, canRemove } from "@/server/rbac";
import { listPending } from "@/server/services/invites";
import { listEmployees } from "@/server/services/members";
import { listTeams } from "@/server/services/teams";

export const metadata = { title: "Team" };

const ASSIGNABLE = ["admin", "manager", "member"] as const;

export default async function TeamPage() {
  const ctx = await requirePageCtx();
  const employees = listEmployees(ctx);
  const teams = listTeams(ctx);
  const demo = ctx.workspaceSlug === DEMO_SLUG; // the backend rejects these writes there, so do not offer them
  const canInvite = can(ctx.role, "invite.manage");
  // listPending throws FORBIDDEN for other roles, so only fetch it for owner/admin.
  const invites = canInvite ? listPending(ctx) : [];
  const rows = employees.map((e) => ({
    ...e,
    isSelf: e.userId === ctx.userId,
    roleOptions: demo || e.userId === ctx.userId ? [] : ASSIGNABLE.filter((r) => canChangeRole(ctx.role, e.role, r)),
    canRemove: !demo && e.userId !== ctx.userId && canRemove(ctx.role, e.role),
  }));
  return (
    <>
      <PageHeader title="Team" description="People, teams and invites for your workspace." />
      {demo && (
        <p role="note" className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
          Disabled in the demo workspace: changing roles, removing members and invites.
        </p>
      )}
      <Tabs defaultValue="employees">
        <TabsList>
          <TabsTrigger value="employees">Employees</TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          {canInvite && <TabsTrigger value="invites">Invites</TabsTrigger>}
        </TabsList>
        <TabsContent value="employees" className="pt-4">
          <EmployeesTable employees={rows} />
        </TabsContent>
        <TabsContent value="teams" className="pt-4">
          <TeamsPanel
            teams={teams}
            people={employees.map((e) => ({ userId: e.userId, name: e.name }))}
            canManage={can(ctx.role, "team.manage")}
          />
        </TabsContent>
        {canInvite && (
          <TabsContent value="invites" className="pt-4">
            <InvitesPanel
              roles={ASSIGNABLE.filter((r) => canInviteRole(ctx.role, r))}
              readOnly={demo}
              invites={invites.map((i) => ({
                id: i.id,
                role: i.role,
                createdAt: formatDateTime(i.createdAt.getTime(), ctx.timezone),
                expiresAt: formatDateTime(i.expiresAt.getTime(), ctx.timezone),
              }))}
            />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
