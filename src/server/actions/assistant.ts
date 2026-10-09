"use server";

import { z } from "zod";
import { defineAction } from "@/server/action";
import { MAX_QUESTION_LENGTH } from "@/server/assistant/prompts";
import { rateLimit } from "@/server/rate-limit";
import * as assistant from "@/server/services/assistant";

const ASK_LIMIT_PER_MINUTE = 60; // not exported: "use server" files may only export async functions

export const askAssistant = defineAction(z.object({ question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH) }), (ctx, input) => {
  // Each question loads the whole workspace and may hit the local LLM; bound it per user.
  rateLimit(`assistant:${ctx.userId}`, ASK_LIMIT_PER_MINUTE, 60_000);
  return assistant.ask(ctx, input.question);
});
