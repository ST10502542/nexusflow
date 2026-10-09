export type AssistantAnswer = {
  label: "Rule-based" | "Local AI";
  kind: "result" | "empty" | "unsupported" | "refused" | "not_found" | "ambiguous";
  interpretation?: string; // "Filter: projects, team = Development, overdue"
  filters?: string[]; // the same chips as structured data (a name may contain a comma, so do not split interpretation)
  message?: string; // empty/unsupported/refused/not_found/ambiguous text (also a "showing N of M" note on a truncated result)
  items?: { id: string; title: string; href: string; meta: string }[];
  table?: { columns: string[]; rows: string[][] }; // workload, revenue, top customers
  summary?: string[]; // ranked risk lines (rule-based) or one LLM-rephrased paragraph
  suggestions?: string[]; // 4 example questions (unsupported) or candidate names (ambiguous / not_found)
  retry?: string[]; // ambiguous / not_found only: runnable questions, same order as `suggestions`
};

export type Named = { id: string; name: string };
export type Catalog = { teams: Named[]; people: Named[]; projects: Named[]; customers: Named[]; selfId?: string };

export type DueWindow = { kind: "this_week" } | { kind: "next_week" } | { kind: "days"; n: number };

export type Intent =
  | { type: "projects"; status: "overdue" | "at_risk" | "open"; team?: Named; lead?: Named; customer?: Named; project?: Named; summarize: boolean }
  | { type: "tasks"; status: "overdue" | "open"; assignee?: Named; team?: Named; project?: Named }
  | { type: "due"; entity: "projects" | "tasks"; window: DueWindow; team?: Named; person?: Named }
  | { type: "workload"; team?: Named }
  | { type: "revenue"; period: "this_month" | "last_month" | "this_year" }
  | { type: "top_customers"; n: number };

export type Parsed =
  | { kind: "intent"; intent: Intent }
  | { kind: "refused" | "unsupported" }
  | { kind: "ambiguous" | "not_found"; phrase: string; options: string[]; retry: string[] };
