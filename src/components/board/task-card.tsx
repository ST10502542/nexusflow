"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVerticalIcon, MessageSquareIcon, MoreHorizontalIcon, PaperclipIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import { DueChip, PriorityMarker, STATUSES, STATUS_META, type TaskStatus } from "@/components/board/task-meta";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TaskCard } from "@/server/services/tasks";
import { cn } from "cn";

type Handle = Pick<ComponentProps<"button">, "onKeyDown" | "onPointerDown"> & Record<string, unknown>;

/** Presentational card. Also rendered (without handle or menu) inside the DragOverlay. */
export function TaskCardView({
  task,
  status,
  handle,
  setHandleRef,
  onMove,
  overlay,
  ghost,
}: {
  task: TaskCard;
  status: TaskStatus;
  handle?: Handle;
  setHandleRef?: (el: HTMLElement | null) => void;
  onMove?: (to: TaskStatus) => void;
  overlay?: boolean;
  ghost?: boolean;
}) {
  return (
    <div
      className={cn(
        "group/card relative rounded-lg border bg-card p-3 text-sm shadow-xs transition-shadow hover:shadow-md",
        overlay && "rotate-2 cursor-grabbing shadow-xl ring-2 ring-primary/40",
        ghost && "border-dashed opacity-40",
        task.overdue && "border-l-2 border-l-destructive",
      )}
    >
      <div className="flex items-start gap-1">
        {handle && (
          <button
            type="button"
            ref={setHandleRef}
            aria-label={`Drag ${task.title}. Press space to pick up, arrow keys to move, space to drop.`}
            className="-ml-1.5 mt-0.5 cursor-grab touch-none rounded p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
            {...handle}
          >
            <GripVerticalIcon className="size-4" />
          </button>
        )}
        <Link
          href={`/tasks/${task.id}`}
          className="line-clamp-2 min-w-0 flex-1 rounded font-medium break-words outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          title={task.title}
        >
          {task.title}
        </Link>
        {onMove && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-xs" aria-label={`Move ${task.title} to…`} className="-mr-1 shrink-0 text-muted-foreground" />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Move to…</DropdownMenuLabel>
                {STATUSES.filter((s) => s !== status).map((s) => (
                  <DropdownMenuItem key={s} onClick={() => onMove(s)}>
                    <span className={cn("size-2 rounded-full", STATUS_META[s].dot)} aria-hidden /> {STATUS_META[s].label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <PriorityMarker priority={task.priority} />
        <DueChip dueDate={task.dueDate} overdue={task.overdue} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-3 tabular-nums">
          <span className="inline-flex items-center gap-1" title="Comments">
            <MessageSquareIcon className="size-3.5" aria-hidden /> {task.commentCount}
            <span className="sr-only">comments</span>
          </span>
          <span className="inline-flex items-center gap-1" title="Attachments">
            <PaperclipIcon className="size-3.5" aria-hidden /> {task.attachmentCount}
            <span className="sr-only">attachments</span>
          </span>
        </span>
        {task.assignee ? (
          <UserAvatar name={task.assignee.name} />
        ) : (
          <span className="text-[11px]">Unassigned</span>
        )}
      </div>
    </div>
  );
}

export function SortableTaskCard({ task, status, onMove }: { task: TaskCard; status: TaskStatus; onMove: (to: TaskStatus) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { status },
  });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className="list-none">
      <TaskCardView
        task={task}
        status={status}
        ghost={isDragging}
        handle={{ ...attributes, ...listeners }}
        setHandleRef={setActivatorNodeRef}
        onMove={onMove}
      />
    </li>
  );
}
