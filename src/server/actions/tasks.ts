"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/action";
import * as tasks from "@/server/services/tasks";

const refresh = () => {
  revalidatePath("/projects/[projectId]", "page");
  revalidatePath("/my-tasks");
  revalidatePath("/dashboard");
};

export const createTask = defineAction(tasks.createTaskSchema, (ctx, input) => {
  const r = tasks.createTask(ctx, input);
  refresh();
  return r;
});

export const updateTask = defineAction(tasks.updateTaskSchema, (ctx, input) => {
  const r = tasks.updateTask(ctx, input);
  refresh();
  revalidatePath(`/tasks/${input.taskId}`);
  return r;
});

export const moveTask = defineAction(tasks.moveTaskSchema, (ctx, input) => {
  const r = tasks.moveTask(ctx, input);
  refresh();
  return r;
});

export const deleteTask = defineAction(z.object({ taskId: z.string() }), (ctx, input) => {
  tasks.deleteTask(ctx, input);
  refresh();
  return {};
});
