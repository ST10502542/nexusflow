"use client";

import { Loader2Icon } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { FormError, FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { signIn } from "@/server/actions/auth";
import type { ActionResult } from "@/server/action";

type State = { result: ActionResult<unknown> | null; email: string };

async function submit(_prev: State, formData: FormData): Promise<State> {
  return { result: await signIn(null, formData), email: String(formData.get("email") ?? "") };
}

export function LoginForm() {
  const [state, action, pending] = useActionState(submit, { result: null, email: "" });
  const error = state.result && !state.result.ok ? state.result.error : undefined;
  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-[1.75rem] leading-9 font-semibold">Welcome back</h1>
        <p className="text-sm text-muted-foreground">Sign in to your workspace.</p>
      </div>
      <form action={action} className="space-y-4" noValidate>
        <FormError message={error?.message} />
        <FormField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          defaultValue={state.email}
          required
          error={error?.fieldErrors?.email?.[0]}
        />
        <FormField
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          error={error?.fieldErrors?.password?.[0]}
        />
        <Button type="submit" size="lg" className="h-10 w-full" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          {pending ? "Signing in" : "Sign in"}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        New to NexusFlow?{" "}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
