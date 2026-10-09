"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { SortableTaskCard } from "@/components/board/task-card";
import { STATUS_META, type TaskStatus } from "@/components/board/task-meta";
import type { TaskCard } from "@/server/services/tasks";
import { cn } from "cn";

export function KanbanColumn({
  status,
  tasks,
  onMove,
}: {
  status: TaskStatus;
  tasks: TaskCard[];
  onMove: (id: string, to: TaskStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const { label, dot } = STATUS_META[status];
  return (
    <section
      aria-label={`${label}, ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`}
      className={cn(
        "flex min-w-72 flex-1 snap-start flex-col rounded-xl border bg-muted/40 p-2 transition-colors",
        isOver && "bg-accent/60 ring-2 ring-primary/30",
      )}
    >
      <header className="flex items-center gap-2 px-2 pt-1 pb-3">
        <span className={cn("size-2 rounded-full", dot)} aria-hidden />
        <h2 className="text-sm font-semibold">{label}</h2>
        <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums ring-1 ring-border">
          {tasks.length}
        </span>
      </header>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2">
          {tasks.map((t) => (
            <SortableTaskCard key={t.id} task={t} status={status} onMove={(to) => onMove(t.id, to)} />
          ))}
          {tasks.length === 0 && (
            <li className="grid flex-1 list-none place-items-center rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              No tasks here. Drag a card in.
            </li>
          )}
        </ul>
      </SortableContext>
    </section>
  );
}
