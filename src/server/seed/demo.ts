// Seeds the "Acme Digital" demo workspace. Allowed raw-db user: only used to reset the demo and backdate the owner row.
// Users go through Better Auth; everything else is inserted through the scoped tenant helper.
import { and, eq, like, ne } from "drizzle-orm";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { createWorkspaceWithOwner, findUserByEmail } from "@/server/db/identity";
import { activity, attachment, comment, customer, deal, member, notification, project, task, team, teamMember, user, workspace } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { addDays, todayIn } from "@/server/domain/dates";
import { addMonths } from "@/server/domain/metrics";
import { allowedMime, newStoredName, removeStored, writeStored } from "@/server/storage";
import { ATTACHMENTS, COMMENTS, CUSTOMERS, DEAL_TITLES, DEMO_PASSWORD, mulberry32, PEOPLE, PROJECTS, TEAMS } from "./data";

type Opts = { name: string; slug: string; emailDomain: string; timezone?: string; now?: Date };
type Row<T extends { $inferInsert: unknown }> = Omit<T["$inferInsert"], "workspaceId">;

/** Deletes the demo workspace (by slug) and demo users (by email domain), then recreates everything. Other workspaces are untouched. */
export async function seedDemo({ name, slug, emailDomain, timezone = "America/New_York", now = new Date() }: Opts) {
  const rng = mulberry32(20260607);
  const int = (n: number) => Math.floor(rng() * n);
  const nowMs = now.getTime();
  const today = todayIn(timezone, now);
  const ago = (days: number, hours = 0) => new Date(nowMs - days * 864e5 - hours * 36e5);
  /** 14:00 UTC on a calendar date (a business hour in the Americas), never in the future. */
  const at = (date: string, hour = 14) => new Date(Math.min(Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00Z`), nowMs));
  const id = () => crypto.randomUUID();

  // 1. Reset. Fail closed if any @emailDomain account belongs to another workspace: never delete a non-demo user.
  const old = db.select({ id: workspace.id }).from(workspace).where(eq(workspace.slug, slug)).get();
  const foreign = db
    .select({ email: user.email })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(and(like(user.email, `%@${emailDomain}`), old ? ne(member.workspaceId, old.id) : undefined))
    .all();
  if (foreign.length) throw new Error(`Refusing to reset the demo: ${foreign.map((f) => f.email).join(", ")} belong to another workspace`);
  const oldFiles = old ? db.select({ n: attachment.storedName }).from(attachment).where(eq(attachment.workspaceId, old.id)).all() : [];
  // One transaction: if the user delete fails (FK), the demo workspace is not left deleted.
  db.transaction((tx) => {
    if (old) tx.delete(workspace).where(eq(workspace.id, old.id)).run(); // cascades to every tenant table
    tx.delete(user).where(like(user.email, `%@${emailDomain}`)).run();
  });
  removeStored(oldFiles.map((f) => f.n));

  // 2. Users (Better Auth hashes the passwords)
  const uid: Record<string, string> = {};
  for (const p of PEOPLE) {
    const email = `${p.email.split("@")[0]}@${emailDomain}`;
    const res = await auth.api.signUpEmail({ body: { name: p.name, email, password: DEMO_PASSWORD } });
    if (findUserByEmail(email)?.id !== res.user.id) throw new Error(`Could not create demo user ${email}`);
    uid[p.key] = res.user.id;
  }
  const person = (key: string) => PEOPLE.find((p) => p.key === key)!;

  // 3. Workspace + everything else, atomically
  const workspaceId = id();
  createWorkspaceWithOwner({ id: workspaceId, name, slug, timezone }, uid.olivia);
  db.update(workspace).set({ createdAt: ago(420) }).where(eq(workspace.id, workspaceId)).run();
  db.update(member).set({ createdAt: ago(person("olivia").joinedDaysAgo) }).where(eq(member.userId, uid.olivia)).run();

  const log: Row<typeof activity>[] = [];
  const act = (actor: string, action: string, itemType: Row<typeof activity>["itemType"], itemId: string, itemName: string, createdAt: Date, projectId?: string, meta?: object) =>
    log.push({ actorId: uid[actor], actorName: person(actor).name, action, itemType, itemId, itemName, projectId: projectId ?? null, meta: meta ? JSON.stringify(meta) : null, createdAt });
  const notes: Row<typeof notification>[] = [];
  const note = (to: string, from: string, type: Row<typeof notification>["type"], text: string, href: string, hoursAgo: number, read = false) =>
    notes.push({ recipientId: uid[to], actorId: uid[from], type, text, href, createdAt: ago(0, hoursAgo), readAt: read ? ago(0, Math.max(1, hoursAgo - 2)) : null });

  const files: { storedName: string; body: string }[] = [];

  tenant({ workspaceId }).transaction((t) => {
    // People and teams
    t.insertMany(member, PEOPLE.filter((p) => p.key !== "olivia").map((p) => ({ userId: uid[p.key], role: p.role, createdAt: ago(p.joinedDaysAgo) })));
    const teamId: Record<string, string> = {};
    for (const n of TEAMS) teamId[n] = id();
    t.insertMany(team, TEAMS.map((n) => ({ id: teamId[n], name: n, nameKey: n.toLowerCase(), createdAt: ago(420) })));
    t.insertMany(teamMember, PEOPLE.map((p) => ({ teamId: teamId[p.team], userId: uid[p.key] })));
    for (const p of PEOPLE) act(p.key, "member.joined", "member", uid[p.key], p.name, ago(p.joinedDaysAgo));

    // Customers: the last three were created this month
    const monthStart = `${today.slice(0, 8)}01`;
    const dom = Number(today.slice(8));
    const customerIds = CUSTOMERS.map(() => id());
    t.insertMany(
      customer,
      CUSTOMERS.map((c, i) => {
        const created = at(i >= 17 ? addDays(today, -Math.min(i - 17, dom - 1)) : addDays(monthStart, -(20 + i * 17)), 10);
        const [first, last] = c.contact.toLowerCase().split(" ");
        const domain = `${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}.example`;
        return {
          id: customerIds[i], name: c.name, contactName: c.contact, contactEmail: `${first}.${last}@${domain}`,
          phone: `+1 555 01${String(10 + i).padStart(2, "0")}`, notes: c.note ?? null, createdAt: created, updatedAt: created,
        };
      }),
    );
    CUSTOMERS.forEach((c, i) => i >= 17 && act("adam", "customer.created", "customer", customerIds[i], c.name, at(addDays(today, -Math.min(i - 17, dom - 1)), 10)));

    // Deals: ~12 months of Won revenue growing ~9% a month, plus an open pipeline and a few lost
    const deals: Row<typeof deal>[] = [];
    const addDeal = (stage: Row<typeof deal>["stage"], valueCents: number, closeDate: string | null, createdAt: Date) => {
      const customerId = customerIds[Math.floor(rng() ** 2 * CUSTOMERS.length)];
      const d = { id: id(), customerId, title: `${DEAL_TITLES[deals.length % DEAL_TITLES.length]}`, stage, valueCents, closeDate, createdAt, updatedAt: createdAt };
      deals.push(d);
      return d;
    };
    const round = (dollars: number) => Math.round(dollars / 50) * 5000;
    for (let i = 0; i < 12; i++) {
      const month = addMonths(today.slice(0, 7), i - 11);
      const n = i === 11 ? 3 : i >= 6 ? 2 : 1;
      const target = 21000 * 1.09 ** i * (0.96 + rng() * 0.08);
      const w = Array.from({ length: n }, () => 0.5 + rng());
      for (const share of w) {
        const day = i === 11 ? 1 + int(dom) : 1 + int(27);
        const closeDate = `${month}-${String(day).padStart(2, "0")}`;
        const d = addDeal("won", round((target * share) / w.reduce((a, b) => a + b)), closeDate, at(addDays(closeDate, -(30 + int(30))), 9));
        act("maya", "deal.created", "deal", d.id, d.title, d.createdAt);
        if (i >= 10) act("maya", "deal.stage_changed", "deal", d.id, d.title, at(closeDate, 16), undefined, { from: "proposal", to: "won" });
      }
    }
    for (const [stage, n] of [["lead", 6], ["qualified", 6], ["proposal", 5]] as const) {
      for (let k = 0; k < n; k++) addDeal(stage, round(8000 + rng() * 52000), addDays(today, 7 + int(80)), ago(2 + int(50)));
    }
    for (let k = 0; k < 4; k++) addDeal("lost", round(6000 + rng() * 30000), addDays(today, -(15 + int(150))), ago(60 + int(120)));
    t.insertMany(deal, deals);

    // Projects and tasks
    const projectIds: Record<string, string> = {};
    const taskRows: Row<typeof task>[] = [];
    const commentRows: Row<typeof comment>[] = [];
    const byProject: Record<string, { id: string; title: string; status: string; assignee: string | null; createdAt: Date; completedAt: Date | null }[]> = {};

    for (const p of PROJECTS) {
      const pid = (projectIds[p.name] = id());
      const created = p.start > 0 ? ago(3) : at(addDays(today, p.start), 9);
      t.insertMany(project, [{
        id: pid, name: p.name, description: p.description, teamId: teamId[p.team], leadId: uid[p.lead],
        customerId: p.customer === undefined ? null : customerIds[p.customer], startDate: addDays(today, p.start), dueDate: addDays(today, p.due),
        status: p.status, createdById: uid.olivia, createdAt: created, updatedAt: ago(int(4)),
      }]);
      act("olivia", "project.created", "project", pid, p.name, created, pid);
      const pos: Record<string, number> = {};
      const list: (typeof byProject)[string] = (byProject[p.name] = []);
      let open = 0;
      let doneIdx = 0;
      [...p.pattern].forEach((ch, j) => {
        const status = ({ d: "done", b: "blocked", i: "in_progress", t: "todo" } as Record<string, NonNullable<Row<typeof task>["status"]>>)[ch];
        const r = rng();
        const priority = status === "blocked" ? (r < 0.5 ? "high" : "urgent") : r < 0.15 ? "low" : r < 0.55 ? "medium" : r < 0.85 ? "high" : "urgent";
        const taskCreated = p.start > 0 ? created : at(addDays(today, p.start + int(5)), 10);
        let dueDate: string | null = null;
        let completedAt: Date | null = null;
        let assignee: string | null;
        if (status === "done") {
          const doneOn = addDays(today, -(p.start > 0 ? 1 : 1 + int(28)));
          completedAt = at(doneOn, 15 + int(4));
          if (completedAt < taskCreated) completedAt = taskCreated;
          dueDate = addDays(doneOn, int(10) - 4); // some late, some on time
          assignee = p.done[doneIdx++ % p.done.length];
        } else {
          const oi = open++;
          assignee = p.open[oi] ?? null;
          if (oi < p.overdue) dueDate = addDays(today, -(1 + int(9)));
          else if (oi % 5 !== 4) dueDate = addDays(today, Math.min(1 + int(14), Math.max(1, p.due)));
        }
        const tid = id();
        taskRows.push({
          id: tid, projectId: pid, title: p.titles[j], status, position: (pos[status] = (pos[status] ?? -1) + 1), priority,
          description: null, assigneeId: assignee ? uid[assignee] : null, createdById: uid[p.lead], dueDate, completedAt,
          version: 1, createdAt: taskCreated, updatedAt: completedAt ?? ago(int(6)),
        });
        list.push({ id: tid, title: p.titles[j], status, assignee, createdAt: taskCreated, completedAt });
        act(p.lead, "task.created", "task", tid, p.titles[j], taskCreated, pid);
        if (completedAt && completedAt > ago(14)) act(assignee ?? p.lead, "task.moved", "task", tid, p.titles[j], completedAt, pid, { from: "in_progress", to: "done" });
        if (assignee && status !== "done" && taskCreated > ago(30)) act(p.lead, "task.assigned", "task", tid, p.titles[j], taskCreated, pid, { assigneeId: uid[assignee] });
      });
    }
    t.insertMany(task, taskRows);

    // Comments on every third task
    const everyTask = PROJECTS.flatMap((p) => byProject[p.name].map((x) => ({ ...x, project: p })));
    everyTask.forEach((x, k) => {
      if (k % 3 !== 0) return;
      for (let c = 0; c < 1 + (rng() < 0.4 ? 1 : 0); c++) {
        const author = PEOPLE[int(PEOPLE.length)];
        const createdAt = at(addDays(todayIn(timezone, x.createdAt), 1 + int(10)), 11 + c);
        const row = { id: id(), taskId: x.id, authorId: uid[author.key], body: COMMENTS[(k + c * 5) % COMMENTS.length], editedAt: k % 9 === 0 ? ago(0, 5) : null, createdAt };
        commentRows.push(row);
        if (createdAt > ago(10)) act(author.key, "comment.added", "comment", row.id, x.title, createdAt, projectIds[x.project.name]);
      }
    });
    t.insertMany(comment, commentRows);

    // Attachments: small generated text files written after the commit
    const targets: [string, number][] = [["Mobile App v2", 0], ["Mobile App v2", 1], ["API Gateway Migration", 0], ["Design System", 0], ["Office Move", 0], ["Q4 Campaign", 0]];
    t.insertMany(
      attachment,
      ATTACHMENTS.map((a, i) => {
        const target = byProject[targets[i][0]][targets[i][1]];
        const ext = a.name.split(".").pop()!;
        const storedName = newStoredName(ext);
        const attId = id();
        files.push({ storedName, body: a.body });
        const createdAt = at(addDays(today, -(2 + i)), 13);
        const uploader = target.assignee ?? "olivia";
        act(uploader, "attachment.added", "attachment", attId, a.name, createdAt, projectIds[targets[i][0]]);
        return { id: attId, taskId: target.id, uploaderId: uid[uploader], originalName: a.name, storedName, mimeType: allowedMime(a.name, "")!, sizeBytes: Buffer.byteLength(a.body), createdAt };
      }),
    );

    // Notifications: Olivia has 6 unread (+2 read); a few for others so every demo role sees a bell
    const find = (pn: string, title: string) => byProject[pn].find((x) => x.title === title)!;
    const href = (x: { id: string }) => `/tasks/${x.id}`;
    const badge = find("Office Move", "Badge access for all staff");
    note("olivia", "ethan", "task_assigned", `You were assigned to "${badge.title}"`, href(badge), 3);
    for (const [from, pn, title, h] of [
      ["maya", "Mobile App v2", "Fix offline sync conflict on reconnect", 5],
      ["tom", "API Gateway Migration", "Route v2 endpoints through the gateway", 9],
      ["priya", "Customer Portal Rebuild", "Fix SSO redirect loop for enterprise tenants", 20],
      ["hannah", "Design System", "Finish form field components", 30],
      ["lena", "Office Move", "Plan the moving-day schedule", 46],
    ] as const) {
      const x = find(pn, title);
      note("olivia", from, "task_comment", `${person(from).name} commented on "${x.title}"`, href(x), h, h > 40);
    }
    note("olivia", "adam", "task_comment", `Adam Reyes commented on "${badge.title}"`, href(badge), 70, true);
    const mob = find("Mobile App v2", "Resolve push token refresh failure on Android");
    note("maya", "olivia", "role_changed", "Your role was changed to Manager", "/team", 100, true);
    note("maya", "olivia", "task_assigned", `You were assigned to "${mob.title}"`, href(mob), 6);
    note("maya", "leo", "task_comment", `Leo Martins commented on "${mob.title}"`, href(mob), 2);
    note("leo", "maya", "task_assigned", `You were assigned to "${find("Mobile App v2", "Rebuild onboarding carousel").title}"`, href(find("Mobile App v2", "Rebuild onboarding carousel")), 8);
    note("adam", "olivia", "role_changed", "Your role was changed to Admin", "/team", 90, true);
    t.insertMany(notification, notes);

    t.insertMany(activity, log);
  });

  for (const f of files) writeStored(f.storedName, Buffer.from(f.body));
  return { workspaceId, userIds: uid };
}
