"use client";

import { Loader2Icon } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { FormError, FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { signUp } from "@/server/actions/auth";
import type { ActionResult } from "@/server/action";

type State = { result: ActionResult<unknown> | null; values: Record<string, string> };

// Re-seed field values after a failed submit (React resets uncontrolled forms); never the password.
async function submit(_prev: State, formData: FormData): Promise<State> {
  formData.set("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
  const values = Object.fromEntries(
    ["name", "email", "company"].map((k) => [k, String(formData.get(k) ?? "")]),
  );
  return { result: await signUp(null, formData), values };
}

export function SignupForm() {
  const [state, action, pending] = useActionState(submit, { result: null, values: {} });
  const error = state.result && !state.result.ok ? state.result.error : undefined;
  const fe = error?.fieldErrors ?? {};
  // Duplicate email comes back as CONFLICT without fieldErrors; show it under the email field.
  const emailError = fe.email?.[0] ?? (error?.code === "CONFLICT" ? error.message : undefined);
  const formError = error && !error.fieldErrors && error.code !== "CONFLICT" ? error.message : undefined;
  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-[1.75rem] leading-9 font-semibold">Create your workspace</h1>
        <p className="text-sm text-muted-foreground">Free to start. You will be the workspace owner.</p>
      </div>
      <form action={action} className="space-y-4" noValidate>
        <FormError message={formError} />
        <FormField id="name" label="Your name" autoComplete="name" defaultValue={state.values.name} required error={fe.name?.[0]} />
        <FormField id="company" label="Company" autoComplete="organization" defaultValue={state.values.company} required error={fe.company?.[0]} />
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
          {pending ? "Creating workspace" : "Create workspace"}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
