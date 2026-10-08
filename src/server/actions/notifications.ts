"use server";

import { z } from "zod";
import { defineAction } from "@/server/action";
import * as notifications from "@/server/services/notifications";

export const markRead = defineAction(z.object({ notificationId: z.string() }), (ctx, input) => {
  notifications.markRead(ctx, input.notificationId);
  return {};
});
export const markAllRead = defineAction(z.object({}), (ctx) => {
  notifications.markAllRead(ctx);
  return {};
});
