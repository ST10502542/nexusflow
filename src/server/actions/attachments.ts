"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/server/action";
import * as attachments from "@/server/services/attachments";

export const deleteAttachment = defineAction(attachments.deleteAttachmentSchema, (ctx, input) => {
  attachments.deleteAttachment(ctx, input);
  revalidatePath("/tasks/[taskId]", "page");
  revalidatePath("/projects/[projectId]", "page");
  return {};
});
