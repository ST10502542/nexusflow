import { z } from "zod";
import { auth } from "@/server/auth";
import { deleteUser, findUserByEmail } from "@/server/db/identity";
import { member, workspace } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { isValidTimeZone } from "@/server/domain/dates";
import { conflict, validation } from "@/server/errors";

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128, "Password must be at most 128 characters"),
  company: z.string().trim().min(1, "Company name is required").max(100),
  timezone: z.string().max(64).default("UTC"),
});
export type SignUpInput = z.input<typeof signUpSchema>;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "workspace";

/** Creates user + workspace + owner member. No session is created (autoSignIn is off). */
export async function signupWithWorkspace(input: SignUpInput) {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    throw validation(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  }
  const { name, email, password, company, timezone } = parsed.data;

  if (findUserByEmail(email)) throw conflict("Email already in use");
  let userId: string;
  try {
    const res = await auth.api.signUpEmail({ body: { name, email, password } });
    userId = res.user.id;
  } catch (e) {
    if (findUserByEmail(email)) throw conflict("Email already in use");
    throw e;
  }
  // Better Auth answers a duplicate email with a synthetic user (anti-enumeration), so confirm the row is real.
  if (findUserByEmail(email)?.id !== userId) throw conflict("Email already in use");

  const workspaceId = crypto.randomUUID();
  const t = tenant({ workspaceId });
  try {
    t.db.transaction((tx) => {
      tx.insert(workspace)
        .values({
          id: workspaceId,
          name: company,
          slug: `${slugify(company)}-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`,
          timezone: isValidTimeZone(timezone) ? timezone : "UTC",
        })
        .run();
      tenant({ workspaceId }, tx).insert(member, { userId, role: "owner" });
    });
  } catch (e) {
    deleteUser(userId); // cascades to account and session
    throw e;
  }
  return { userId, workspaceId };
}
