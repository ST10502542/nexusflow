"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/server/action";
import * as comments from "@/server/services/comments";

export const addComment = defineAction(comments.addCommentSchema, (ctx, input) => {
  const r = comments.addComment(ctx, input);
  revalidatePath(`/tasks/${input.taskId}`);
  revalidatePath("/projects/[projectId]", "page");
  return r;
});

export const editComment = defineAction(comments.editCommentSchema, (ctx, input) => {
  comments.editComment(ctx, input);
  revalidatePath("/tasks/[taskId]", "page");
  return {};
});

export const deleteComment = defineAction(z.object({ commentId: z.string() }), (ctx, input) => {
  comments.deleteComment(ctx, input);
  revalidatePath("/tasks/[taskId]", "page");
  revalidatePath("/projects/[projectId]", "page");
  return {};
});
