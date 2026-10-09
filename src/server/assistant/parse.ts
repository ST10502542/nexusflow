// Pure: question + catalog -> typed intent. No I/O, no LLM. Anything it can't type becomes "unsupported".
import { MAX_QUESTION_LENGTH } from "./prompts";
import type { Catalog, DueWindow, Intent, Named, Parsed } from "./types";

const VERB = "(?:delete|remove|create|add|update|change|assign|move|mark|close|archive|rename|set|edit)";
// Refuse only imperative/write requests: verb-led ("delete all tasks"), politely asked ("please remove", "can you close"), or a verb
// starting a later clause ("show tasks and delete them"). Read questions that merely contain the word ("which projects close this week?") pass.
// Alternatives must not overlap inside the `*` (an optional "please" after "you" made "can you please " x N backtrack 2^N): the outer
// repeat already matches "can you" then "please".
const LEAD = String.raw`(?:please\s+|kindly\s+|(?:can|could|would|will)\s+you\s+|i\s+(?:want|need)\s+(?:you\s+)?to\s+|i'?d\s+like\s+(?:you\s+)?to\s+|let'?s\s+|go\s+ahead\s+and\s+)*`;
const WRITE_REQUEST = new RegExp(String.raw`(?:^|[.;!]\s*|\b(?:and|then|also)\s+)` + LEAD + VERB + String.raw`\b`);

// Words that end a team/person phrase (and are never part of one).
const STOP = new Set(
  ("assigned to the for by of on in owned a an from with all me show list what which whats is are does do overdue late open at risk risky " +
    "project projects task tasks workload and our my that have has due this next week days day within summarize summarise biggest risks " +
    "team teams lead led who whose tell give get")
    .split(" "),
);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const lcp = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

function levenshtein(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Tiers, first non-empty wins: exact name, exact name word, then prefix (>=3 chars) or common prefix >=5. */
function matches(phrase: string, list: Named[]): Named[] {
  const p = norm(phrase);
  if (!p) return [];
  const forms = (n: Named) => [norm(n.name), ...words(n.name).map(norm)];
  const tiers = [
    (n: Named) => norm(n.name) === p,
    (n: Named) => words(n.name).map(norm).includes(p),
    (n: Named) => forms(n).some((c) => (p.length >= 3 && c.startsWith(p)) || lcp(c, p) >= 5),
  ];
  for (const t of tiers) {
    const hit = list.filter(t);
    if (hit.length) return hit;
  }
  return [];
}

type Resolved = { ok: true; ref: Named | undefined } | { ok: false; result: Parsed };

function resolve(phrase: string | undefined, kind: "team" | "person", q: string, c: Catalog): Resolved {
  if (!phrase) return { ok: true, ref: undefined };
  if (kind === "person" && ["me", "myself"].includes(phrase)) {
    const self = c.people.find((p) => p.id === c.selfId);
    if (self) return { ok: true, ref: self };
  }
  const found = matches(phrase, kind === "team" ? c.teams : c.people);
  if (found.length === 1) return { ok: true, ref: found[0] };
  // A person suggested for a team phrase also swallows the word "team", so the retry parses as a person filter.
  const retryFor = (name: string) =>
    q.replace(new RegExp(words(phrase).join("[^a-zA-Z0-9]+") + (kind === "team" && c.people.some((x) => x.name === name) ? "(?:[^a-zA-Z0-9]+teams?)?" : ""), "i"), name);
  if (found.length > 1) {
    const options = found.map((f) => f.name).sort();
    return { ok: false, result: { kind: "ambiguous", phrase, options, retry: options.map(retryFor) } };
  }
  // Both sides capped at 64 chars: O(64*64) per name, so a 500-char phrase vs long names cannot burn CPU (ranking is unaffected).
  const dist = (n: Named) => Math.min(...[n.name.toLowerCase(), ...words(n.name)].map((w) => levenshtein(w.slice(0, 64), phrase.slice(0, 64))));
  const options = [...c.teams, ...c.people]
    .map((n) => ({ n: n.name, d: dist(n) }))
    .sort((a, b) => a.d - b.d || a.n.localeCompare(b.n))
    .slice(0, 3)
    .map((x) => x.n);
  return { ok: false, result: { kind: "not_found", phrase, options, retry: options.map(retryFor) } };
}

/** Words directly before "team" (up to 3), stopping at a stop word. */
function teamPhrase(tokens: string[]) {
  const i = tokens.findIndex((t) => t === "team" || t === "teams");
  if (i < 0) return undefined;
  const out: string[] = [];
  for (let j = i - 1; j >= 0 && out.length < 3 && !STOP.has(tokens[j]); j--) out.unshift(tokens[j]);
  return out.length ? out.join(" ") : undefined;
}

const OPENERS = [["assigned", "to"], ["led", "by"], ["owned", "by"], ["assigned"], ["for"], ["by"], ["lead"]];

/** Up to 3 words after assigned to / for / by / led by / lead, unless they are followed by "team". */
function personPhrase(tokens: string[]) {
  for (let i = 0; i < tokens.length; i++) {
    const opener = OPENERS.find((o) => o.every((w, k) => tokens[i + k] === w));
    if (!opener) continue;
    let j = i + opener.length;
    while (tokens[j] === "the" || tokens[j] === "a") j++;
    if (tokens[j] === "me" || tokens[j] === "myself") return "me";
    const out: string[] = [];
    while (j < tokens.length && out.length < 3 && !STOP.has(tokens[j])) out.push(tokens[j++]);
    if (out.length && tokens[j] !== "team" && tokens[j] !== "teams") return out.join(" ");
  }
  return /\bmy\b/.test(tokens.join(" ")) ? "me" : undefined;
}

/** Longest catalog name appearing in the (lowercased) text; also returns the text with that name masked out. */
function findNamed(lower: string, list: Named[]): { ref?: Named; rest: string } {
  const ref = [...list].filter((n) => n.name.trim().length >= 3).sort((a, b) => b.name.length - a.name.length).find((n) => lower.includes(n.name.toLowerCase()));
  return ref ? { ref, rest: lower.replace(ref.name.toLowerCase(), " ") } : { rest: lower };
}

function dueWindow(lower: string): DueWindow | undefined {
  if (/\bdue\b.*\bthis week\b/.test(lower)) return { kind: "this_week" };
  if (/\bdue\b.*\bnext week\b/.test(lower)) return { kind: "next_week" };
  const m = lower.match(/\bdue\b.*?\b(?:within|in the next|in next|in)\s+(\d+)\s+days?\b/) ?? lower.match(/\bnext\s+(\d+)\s+days\b/);
  return m ? { kind: "days", n: Math.min(Math.max(Number(m[1]), 1), 365) } : undefined;
}

export function parse(question: string, catalog: Catalog): Parsed {
  const q = question.trim().slice(0, MAX_QUESTION_LENGTH);
  const lower = q.toLowerCase();
  if (WRITE_REQUEST.test(lower)) return { kind: "refused" };

  // 1. intent, most specific first
  const topN = lower.match(/\btop\s+(\d+\s+)?customers?\b/);
  const window = dueWindow(lower);
  const hasProject = /\bprojects?\b/.exec(lower);
  const hasTask = /\btasks?\b/.exec(lower);
  let intent: Intent["type"] | undefined;
  if (topN) intent = "top_customers";
  else if (/\brevenue\b/.test(lower)) intent = "revenue";
  else if (/\bwork ?load\b|\bhow busy\b|\bopen tasks per\b/.test(lower)) intent = "workload";
  else if (window) intent = "due";
  else if (hasProject && (!hasTask || hasProject.index < hasTask.index)) intent = "projects";
  else if (hasTask) intent = "tasks";
  if (!intent) return { kind: "unsupported" };

  if (intent === "top_customers") return { kind: "intent", intent: { type: "top_customers", n: Math.min(Math.max(Number(topN![1] ?? 5), 1), 20) } };
  if (intent === "revenue") {
    const period = /\blast month\b/.test(lower) ? "last_month" : /\b(this year|year to date|ytd)\b/.test(lower) ? "this_year" : "this_month";
    return { kind: "intent", intent: { type: "revenue", period } };
  }

  // 2. entities. Project/customer names are masked first so words inside them are not read as people or teams.
  const proj = findNamed(lower, catalog.projects);
  const cust = intent === "projects" ? findNamed(proj.rest, catalog.customers) : { ref: undefined, rest: proj.rest };
  const tokens = words(cust.rest);
  const t = resolve(teamPhrase(tokens), "team", q, catalog);
  if (!t.ok) return t.result;
  const p = resolve(personPhrase(tokens), "person", q, catalog);
  if (!p.ok) return p.result;
  const team = t.ref;
  const person = p.ref;

  if (intent === "workload") return { kind: "intent", intent: { type: "workload", team } };
  if (intent === "due") {
    const entity = hasProject && !hasTask ? "projects" : "tasks";
    return { kind: "intent", intent: { type: "due", entity, window: window!, team, person } };
  }
  if (intent === "projects") {
    const status = /\b(overdue|late|past due|behind schedule)\b/.test(lower) ? "overdue" : /\bat[- ]risk\b|\brisky\b/.test(lower) ? "at_risk" : "open";
    return {
      kind: "intent",
      intent: { type: "projects", status, team, lead: person, customer: cust.ref, project: proj.ref, summarize: status !== "open" || /summar|risk|biggest|worst/.test(lower) },
    };
  }
  const status = /\b(overdue|late|past due)\b/.test(lower) ? "overdue" : "open";
  return { kind: "intent", intent: { type: "tasks", status, assignee: person, team, project: proj.ref } };
}
