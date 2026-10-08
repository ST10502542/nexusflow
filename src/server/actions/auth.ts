"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { defineAction } from "@/server/action";
import { auth } from "@/server/auth";
import { deleteSessions, findMembership } from "@/server/db/identity";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { signUpSchema, signupWithWorkspace } from "@/server/services/account";
import { acceptInvite as acceptInviteService, acceptInviteSchema } from "@/server/services/invites";

export const signUp = defineAction(
  signUpSchema,
  async (input) => {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    rateLimit(`signup:${ip}`, 20, 15 * 60_000);
    await signupWithWorkspace(input);
    await auth.api.signInEmail({
      body: { email: input.email, password: input.password },
      headers: await headers(),
    });
    redirect("/dashboard");
  },
  { public: true },
);

export const signIn = defineAction(
  z.object({ email: z.string().min(1).max(254), password: z.string().min(1).max(128) }),
  async (input) => {
    rateLimit(`signin:${input.email.trim().toLowerCase()}`, 10, 15 * 60_000);
    let userId: string;
    try {
      const res = await auth.api.signInEmail({ body: input, headers: await headers() });
      userId = res.user.id;
    } catch {
      throw new AppError("UNAUTHENTICATED", "Invalid email or password");
    }
    if (!findMembership(userId)) {
      deleteSessions(userId); // no session is kept for a removed member
      throw new AppError("UNAUTHENTICATED", "This account is no longer part of a workspace.");
    }
    redirect("/dashboard");
  },
  { public: true },
);

export const signOut = defineAction(
  z.object({}),
  async () => {
    await auth.api.signOut({ headers: await headers() });
    redirect("/login");
  },
  { public: true },
);

export const acceptInvite = defineAction(
  acceptInviteSchema,
  async (input) => {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    rateLimit(`invite:${ip}`, 20, 15 * 60_000);
    await acceptInviteService(input);
    await auth.api.signInEmail({
      body: { email: input.email, password: input.password },
      headers: await headers(),
    });
    redirect("/dashboard");
  },
  { public: true },
);
