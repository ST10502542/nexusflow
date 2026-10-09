import { STAGES, type DealStage } from "@/components/crm/deal-stage";
import { STATUS_LABEL } from "@/components/projects/project-badges";
import { STATUS_META, type TaskStatus } from "@/components/board/task-meta";

const VERBS: Record<string, string> = {
  "comment.added": "commented on",
  "attachment.added": "attached a file to",
  "task.created": "created",
  "project.created": "created",
  "customer.created": "created",
  "deal.created": "created",
  "task.assigned": "assigned",
  "task.deleted": "deleted",
  "project.deleted": "deleted",
  "project.updated": "updated",
  "member.removed": "removed",
};

const words = (s: string) => s.replace(/_/g, " ");

/** Human sentence parts for a log row: actor + verb + item name + tail. Unknown actions fall back to the raw verb. */
export function describeActivity(action: string, meta: string | null): [verb: string, tail: string] {
  let m: { from?: string; to?: string; role?: string } = {};
  try {
    m = meta ? JSON.parse(meta) : {};
  } catch {
    // malformed meta: fall back to the bare verb
  }
  const to = m.to ?? "";
  switch (action) {
    case "deal.stage_changed":
      return ["moved", to ? ` to ${STAGES[to as DealStage]?.label ?? words(to)}` : ""];
    case "task.moved":
      return ["moved", to ? ` to ${STATUS_META[to as TaskStatus]?.label ?? words(to)}` : ""];
    case "project.status_changed":
      return ["changed", to ? ` to ${Object.hasOwn(STATUS_LABEL, to) ? STATUS_LABEL[to as keyof typeof STATUS_LABEL] : words(to)}` : ""];
    case "member.joined":
      return ["joined", m.role ? ` as ${m.role}` : ""];
    case "member.role_changed":
      return ["changed the role of", m.from && m.to ? `, from ${m.from} to ${m.to}` : ""];
    default:
      return [Object.hasOwn(VERBS, action) ? VERBS[action] : action.replace(/[._]/g, " "), ""];
  }
}
