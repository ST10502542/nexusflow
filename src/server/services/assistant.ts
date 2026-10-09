import type { Ctx } from "@/server/context";
import { validation } from "@/server/errors";
import { catalogOf, execute, load } from "@/server/assistant/run";
import { parse } from "@/server/assistant/parse";
import { rephrase } from "@/server/assistant/ollama";
import { MAX_QUESTION_LENGTH, REFUSED_MESSAGE, SUGGESTED_PROMPTS } from "@/server/assistant/prompts";
import { summarize } from "@/server/assistant/summarize";
import type { AssistantAnswer } from "@/server/assistant/types";

/** Read-only by construction: this module only calls parse (pure), load (selects) and execute (pure). Any member may ask (Q4/AC-S5-10). */
export async function ask(ctx: Ctx, question: string, now: Date = new Date()): Promise<AssistantAnswer> {
  const q = question.trim();
  if (!q || q.length > MAX_QUESTION_LENGTH) throw validation({ question: [`Ask a question of 1 to ${MAX_QUESTION_LENGTH} characters`] });
  const label = "Rule-based" as const;

  const data = load(ctx, now);
  const parsed = parse(q, catalogOf(data));
  switch (parsed.kind) {
    case "refused":
      return { label, kind: "refused", message: REFUSED_MESSAGE };
    case "unsupported":
      return { label, kind: "unsupported", message: "I can't answer that yet. Try one of these:", suggestions: [...SUGGESTED_PROMPTS] };
    case "ambiguous":
      return { label, kind: "ambiguous", message: `"${parsed.phrase}" matches more than one name: ${parsed.options.join(", ")}. Which one did you mean?`, suggestions: parsed.options, retry: parsed.retry };
    case "not_found":
      return {
        label,
        kind: "not_found",
        message: `I couldn't find a team or person named "${parsed.phrase}". Closest matches: ${parsed.options.join(", ")}`,
        suggestions: parsed.options,
        retry: parsed.retry,
      };
  }

  const r = execute(parsed.intent, data);
  const base = { label, interpretation: r.interpretation, filters: r.filters };
  if (!r.items?.length && !r.table) return { ...base, kind: "empty", message: r.empty };
  const summary = r.risks?.length ? summarize(r.risks) : undefined;
  const answer: AssistantAnswer = { ...base, kind: "result", items: r.items, table: r.table, message: r.message, summary };
  const reworded = summary ? await rephrase(summary) : null;
  return reworded ? { ...answer, label: "Local AI", summary: [reworded] } : answer;
}
