"use client";

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { KanbanColumn } from "@/components/board/kanban-column";
import { TaskCardView } from "@/components/board/task-card";
import { STATUSES, STATUS_META, type TaskStatus } from "@/components/board/task-meta";
import { moveTask } from "@/server/actions/tasks";
import type { TaskCard } from "@/server/services/tasks";

export type Columns = Record<TaskStatus, TaskCard[]>;

const isStatus = (id: unknown): id is TaskStatus => STATUSES.includes(id as TaskStatus);
const locate = (cols: Columns, id: string) => {
  if (isStatus(id)) return id;
  return STATUSES.find((s) => cols[s].some((t) => t.id === id));
};

/** Left/Right jump to the neighbouring column's droppable (sortable's getter can't leave its own list). */
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const dir = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
  const { droppableRects, collisionRect } = args.context;
  if (!dir || !collisionRect) return sortableKeyboardCoordinates(event, args);
  event.preventDefault();
  const cols = STATUSES.map((s) => droppableRects.get(s)).filter((r) => !!r);
  const cur = cols.reduce((acc, r, i) => (r.left <= collisionRect.left + 1 ? i : acc), 0);
  const target = cols[cur + dir];
  if (!target) return undefined;
  return { x: target.left + (collisionRect.left - cols[cur].left), y: target.top + 8 };
};

export function KanbanBoard({ columns }: { columns: Columns }) {
  const router = useRouter();
  const [cols, setCols] = useState(columns);
  const [seen, setSeen] = useState(columns);
  const [active, setActive] = useState<{ task: TaskCard; status: TaskStatus; snapshot: Columns } | null>(null);

  // The server is the source of truth: adopt fresh props after router.refresh(), but never mid-drag.
  if (seen !== columns && !active) {
    setSeen(columns);
    setCols(columns);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );

  /** Optimistic: the caller already updated `cols`; persist, and roll back to `snapshot` on any failure. */
  async function persist(id: string, to: TaskStatus, index: number, snapshot: Columns, success?: string) {
    try {
      const r = await moveTask({ taskId: id, toStatus: to, toIndex: index });
      if (!r.ok) throw new Error(r.error.message);
      if (success) toast.success(success);
      router.refresh();
    } catch (e) {
      setCols(snapshot);
      toast.error(e instanceof Error ? e.message : "Could not move the task, it was put back.");
    }
  }

  /** "Move to" menu: append to the bottom of the target column (the guaranteed keyboard path). */
  function moveVia(id: string, to: TaskStatus) {
    const from = locate(cols, id);
    const t = from && cols[from].find((c) => c.id === id);
    if (!from || !t || from === to) return;
    setCols({ ...cols, [from]: cols[from].filter((c) => c.id !== id), [to]: [...cols[to], t] });
    void persist(id, to, cols[to].length, cols, `Moved to ${STATUS_META[to].label}`);
  }

  function onDragStart({ active: a }: DragStartEvent) {
    const status = locate(cols, String(a.id));
    const task = status && cols[status].find((t) => t.id === a.id);
    if (status && task) setActive({ task, status, snapshot: cols });
  }

  function onDragOver({ active: a, over }: DragOverEvent) {
    if (!over) return;
    const from = locate(cols, String(a.id));
    const to = locate(cols, String(over.id));
    if (!from || !to || from === to) return;
    const item = cols[from].find((t) => t.id === a.id);
    if (!item) return;
    const overIndex = cols[to].findIndex((t) => t.id === over.id);
    const below = !!a.rect.current.translated && a.rect.current.translated.top > over.rect.top + over.rect.height / 2;
    const index = overIndex < 0 ? cols[to].length : overIndex + (below ? 1 : 0);
    setCols({
      ...cols,
      [from]: cols[from].filter((t) => t.id !== a.id),
      [to]: [...cols[to].slice(0, index), item, ...cols[to].slice(index)],
    });
  }

  function onDragEnd({ active: a, over }: DragEndEvent) {
    const start = active;
    setActive(null);
    if (!start) return;
    if (!over) return setCols(start.snapshot);
    const id = String(a.id);
    const status = locate(cols, id);
    if (!status) return setCols(start.snapshot);
    let next = cols;
    const oldIndex = cols[status].findIndex((t) => t.id === id);
    const overIndex = isStatus(over.id) ? -1 : cols[status].findIndex((t) => t.id === over.id);
    if (overIndex >= 0 && overIndex !== oldIndex) {
      next = { ...cols, [status]: arrayMove(cols[status], oldIndex, overIndex) };
      setCols(next);
    }
    const index = next[status].findIndex((t) => t.id === id);
    const origin = start.snapshot[start.status].findIndex((t) => t.id === id);
    if (status === start.status && index === origin) return;
    void persist(id, status, index, start.snapshot);
  }

  const title = (id: unknown) => {
    const s = locate(cols, String(id));
    return (s && cols[s].find((t) => t.id === id)?.title) || "Task";
  };
  const where = (id: unknown) => {
    const s = locate(cols, String(id));
    return s ? `${STATUS_META[s].label}, position ${cols[s].findIndex((t) => t.id === id) + 1} of ${cols[s].length}` : "";
  };
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => `Picked up ${title(a.id)}.`,
    onDragOver: ({ active: a, over }) => (over ? `${title(a.id)} is over ${where(a.id)}.` : undefined),
    onDragEnd: ({ active: a, over }) =>
      over ? `${title(a.id)} dropped. ${where(a.id)}.` : `${title(a.id)} dropped outside a column.`,
    onDragCancel: ({ active: a }) => `Move cancelled. ${title(a.id)} returned to its place.`,
  };

  return (
    <DndContext
      id="kanban"
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={{ announcements }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        if (active) setCols(active.snapshot);
        setActive(null);
      }}
    >
      <div className="-mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-3">
        {STATUSES.map((s) => (
          <KanbanColumn key={s} status={s} tasks={cols[s]} onMove={moveVia} />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {active && <TaskCardView task={active.task} status={active.status} overlay />}
      </DragOverlay>
    </DndContext>
  );
}
