"use client";

import { ArrowUpIcon, Loader2Icon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { askAssistant } from "@/server/actions/assistant";
import { MAX_QUESTION_LENGTH, SUGGESTED_PROMPTS } from "@/server/assistant/prompts";
import type { AssistantAnswer } from "@/server/assistant/types";

type Turn = { id: number; question: string; answer?: AssistantAnswer };

const KIND_BADGE: [string, string][] = [
  ["/projects/", "Project"],
  ["/tasks/", "Task"],
  ["/customers/", "Customer"],
];

const CHIP = "h-auto min-h-8 max-w-full whitespace-normal rounded-full py-1.5 text-left";

export function AssistantChat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);

  async function ask(raw: string) {
    const question = raw.trim();
    if (!question || pending) return;
    const id = nextId.current++;
    setPending(true);
    setDraft("");
    setTurns((t) => [...t, { id, question }]);
    try {
      const r = await askAssistant({ question });
      if (!r.ok) throw new Error(r.error.message);
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer: r.data } : x)));
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "The assistant could not answer. Try again.");
      setTurns((t) => t.filter((x) => x.id !== id));
      setDraft(question);
    } finally {
      setPending(false);
      // The textarea is disabled while pending; refocus once React re-enables it.
      setTimeout(() => input.current?.focus(), 0);
    }
  }

  const composer = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void ask(draft);
      }}
      className="surface p-3 focus-within:ring-3 focus-within:ring-ring/30"
    >
      <label htmlFor="assistant-input" className="sr-only">
        Ask the assistant
      </label>
      <Textarea
        id="assistant-input"
        ref={input}
        value={draft}
        maxLength={MAX_QUESTION_LENGTH}
        rows={2}
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void ask(draft);
          }
        }}
        placeholder="Ask about overdue projects, workload, top customers..."
        className="max-h-40 resize-none border-0 bg-transparent px-1 text-base shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          <kbd className="font-sans">Enter</kbd> to send, <kbd className="font-sans">Shift+Enter</kbd> for a new line
        </p>
        <div className="flex items-center gap-3">
          <span
            className={`text-xs tabular-nums ${draft.length >= MAX_QUESTION_LENGTH - 50 ? "text-destructive" : "text-muted-foreground"}`}
            aria-label={`${draft.length} of ${MAX_QUESTION_LENGTH} characters`}
          >
            {draft.length}/{MAX_QUESTION_LENGTH}
          </span>
          <Button type="submit" size="icon" aria-label="Send question" disabled={pending || !draft.trim()}>
            {pending ? <Loader2Icon className="animate-spin motion-reduce:animate-none" /> : <ArrowUpIcon />}
          </Button>
        </div>
      </div>
    </form>
  );

  if (turns.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 pt-6 sm:pt-12">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <SparklesIcon className="size-6" />
          </span>
          <h2 className="text-xl font-semibold">What do you want to know?</h2>
          <p className="max-w-md text-sm text-muted-foreground">Ask in plain English. Answers come straight from your projects, tasks and customers, and link back to the records.</p>
        </div>
        {composer}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground">Try asking</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested questions">
            {SUGGESTED_PROMPTS.map((s) => (
              <Button key={s} type="button" variant="outline" size="sm" className={CHIP} disabled={pending} onClick={() => void ask(s)}>
                {s}
              </Button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-6" aria-live="polite" aria-busy={pending}>
        {turns.map((t) => (
          <div key={t.id} className="flex flex-col gap-3">
            <p className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-sm break-words whitespace-pre-wrap text-primary-foreground">{t.question}</p>
            {t.answer ? (
              <AnswerCard answer={t.answer} pending={pending} onAsk={(q) => void ask(q)} />
            ) : (
              <div className="surface flex items-center gap-2 self-start px-4 py-3 text-sm text-muted-foreground" role="status">
                <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" />
                Thinking...
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="sticky bottom-4 z-[1] bg-background/80 pt-2 backdrop-blur">{composer}</div>
    </div>
  );
}

function AnswerCard({ answer: a, pending, onAsk }: { answer: AssistantAnswer; pending: boolean; onAsk: (q: string) => void }) {
  const filters = a.filters ?? [];
  const clarify = (a.kind === "ambiguous" || a.kind === "not_found") && !!a.retry?.length;
  return (
    <section aria-label="Assistant answer" className="surface flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={a.label === "Local AI" ? "default" : "secondary"}>
          <SparklesIcon data-icon="inline-start" />
          {a.label}
        </Badge>
        {filters.length > 0 && (
          <>
            <span className="text-xs text-muted-foreground">Interpreted as:</span>
            {filters.map((f, i) => (
              <Badge key={`${i}-${f}`} variant="outline" className="font-normal">
                {f}
              </Badge>
            ))}
          </>
        )}
      </div>

      {a.message && <p className={`text-sm break-words ${a.kind === "refused" ? "text-destructive" : ""}`}>{a.message}</p>}

      {a.summary && a.summary.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg bg-muted/60 p-3">
          <h3 className="text-xs font-medium text-muted-foreground">Biggest risks</h3>
          {a.summary.map((s, i) => (
            <p key={i} className="text-sm break-words">
              {s}
            </p>
          ))}
        </div>
      )}

      {a.items && a.items.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {a.items.map((it) => (
            <li key={it.id} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant="secondary" className="shrink-0">
                  {KIND_BADGE.find(([p]) => it.href.startsWith(p))?.[1] ?? "Item"}
                </Badge>
                <Link href={it.href} className="truncate text-sm font-medium hover:underline" title={it.title}>
                  {it.title}
                </Link>
              </div>
              <span className="text-xs text-muted-foreground sm:ml-auto sm:text-right">{it.meta}</span>
            </li>
          ))}
        </ul>
      )}

      {a.table && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                {a.table.columns.map((c) => (
                  <TableHead key={c}>{c}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.table.rows.map((r, i) => (
                <TableRow key={i}>
                  {r.map((c, j) => (
                    <TableCell key={j} className={j === 0 ? "font-medium" : "tabular-nums"}>
                      {c}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {a.suggestions && a.suggestions.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground">{clarify ? "Pick one to run it" : "Try one of these"}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Suggestions">
            {a.suggestions.map((s, i) => (
              <Button key={s} type="button" variant="outline" size="sm" className={CHIP} disabled={pending} onClick={() => onAsk(clarify ? (a.retry?.[i] ?? s) : s)}>
                {s}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
