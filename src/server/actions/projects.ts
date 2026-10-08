"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/action";
import * as projects from "@/server/services/projects";

const refresh = () => {
  revalidatePath("/projects");
  revalidatePath("/dashboard");
};

export const createProject = defineAction(projects.projectSchema, (ctx, input) => {
  const r = projects.createProject(ctx, input);
  refresh();
  return r;
});

export const updateProject = defineAction(
  projects.projectFields.extend({ projectId: z.string() }).refine((p) => !p.startDate || !p.dueDate || p.dueDate >= p.startDate, {
    message: "Due date can't be before the start date",
    path: ["dueDate"],
  }),
  (ctx, input) => {
    projects.updateProject(ctx, input);
    refresh();
    revalidatePath(`/projects/${input.projectId}`);
    return {};
  },
);

export const deleteProject = defineAction(z.object({ projectId: z.string() }), (ctx, input) => {
  projects.deleteProject(ctx, input);
  refresh();
  return {};
});
