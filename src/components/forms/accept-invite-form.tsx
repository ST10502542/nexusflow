"use client";

import { Loader2Icon, LogOutIcon } from "lucide-react";
import { useActionState, useTransition } from "react";
import { FormError, FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { acceptInvite, signOut } from "@/server/actions/auth";
import type { ActionResult } from "@/server/action";

type State = { result: ActionResult<unknown> | null; values: Record<string, string> };

// Re-seed field values after a failed submit (React resets uncontrolled forms); never the password.
async function submit(_prev: State, formData: FormData): Promise<State> {
  const values = Object.fromEntries(["name", "email"].map((k) => [k, String(formData.get(k) ?? "")]));
  return { result: await acceptInvite(null, formData), values };
}

export function AcceptInviteForm({ token, workspaceName, role }: { token: string; workspaceName: string; role: string }) {
  const [state, action, pending] = useActionState(submit, { result: null, values: {} });
  const error = state.result && !state.result.ok ? state.result.error : undefined;
  const fe = error?.fieldErrors ?? {};
  const emailError = fe.email?.[0] ?? (error?.message === "This email already has an account" ? error.message : undefined);
  const formError = error && !error.fieldErrors && !emailError ? error.message : undefined;
  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-[1.75rem] leading-9 font-semibold">Join {workspaceName}</h1>
        <p className="text-sm text-muted-foreground">
          You have been invited as <span className="font-medium text-foreground capitalize">{role}</span>. Create your account to continue.
        </p>
      </div>
      <form action={action} className="space-y-4" noValidate>
        <FormError message={formError} />
        <input type="hidden" name="token" value={token} />
        <FormField id="name" label="Your name" autoComplete="name" defaultValue={state.values.name} required error={fe.name?.[0]} />
        <FormField id="email" label="Work email" type="email" autoComplete="email" defaultValue={state.values.email} required error={emailError} />
        <FormField
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          placeholder="At least 8 characters"
          error={fe.password?.[0]}
        />
        <Button type="submit" size="lg" className="h-10 w-full" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          {pending ? "Joining" : "Join workspace"}
        </Button>
      </form>
    </div>
  );
}

export function InviteSignOut() {
  const [pending, start] = useTransition();
  return (
    <Button size="lg" className="h-10" disabled={pending} onClick={() => start(async () => void (await signOut({})))}>
      <LogOutIcon /> Sign out
    </Button>
  );
}
