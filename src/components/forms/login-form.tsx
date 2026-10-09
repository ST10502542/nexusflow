"use client";

import { Loader2Icon } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { FormError, FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { signIn, signInDemo } from "@/server/actions/auth";
import { DEMO_PASSWORD, PEOPLE } from "@/server/seed/data";
import type { ActionResult } from "@/server/action";

type State = { result: ActionResult<unknown> | null; email: string };

async function submit(_prev: State, formData: FormData): Promise<State> {
  return { result: await signIn(null, formData), email: String(formData.get("email") ?? "") };
}

// One login per role (owner, admin, manager, member): public test values from the seed.
const DEMO_LOGINS = PEOPLE.filter((p, i, all) => all.findIndex((q) => q.role === p.role) === i);

export function LoginForm() {
  const [state, action, pending] = useActionState(submit, { result: null, email: "" });
  const [demoPending, startDemo] = useTransition();
  const [demoError, setDemoError] = useState<string>();
  // Click-to-fill: bumping `fill.n` remounts the uncontrolled inputs with the chosen defaults.
  const [fill, setFill] = useState<{ n: number; email?: string; password?: string }>({ n: 0 });
  const error = state.result && !state.result.ok ? state.result.error : undefined;
  const busy = pending || demoPending;
  const exploreDemo = () =>
    startDemo(async () => {
      setDemoError(undefined);
      const res = await signInDemo({}); // redirects on success; only an error result returns
      if (res && !res.ok) setDemoError(res.error.message);
    });
  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-[1.75rem] leading-9 font-semibold">Welcome back</h1>
        <p className="text-sm text-muted-foreground">Sign in to your workspace.</p>
      </div>
      <div className="space-y-3">
        <FormError message={demoError} />
        <Button type="button" size="lg" className="h-10 w-full" onClick={exploreDemo} disabled={busy}>
          {demoPending && <Loader2Icon className="animate-spin" />}
          {demoPending ? "Opening the demo" : "Explore the demo"}
        </Button>
        <p className="text-center text-[0.8rem] text-muted-foreground">One click, no sign-up. Signs in as the demo owner.</p>
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        or sign in
        <Separator className="flex-1" />
      </div>
      <form action={action} className="space-y-4" noValidate>
        <FormError message={error?.message} />
        <FormField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          key={`email-${fill.n}`}
          defaultValue={fill.email ?? state.email}
          required
          error={error?.fieldErrors?.email?.[0]}
        />
        <FormField
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          key={`password-${fill.n}`}
          defaultValue={fill.password}
          required
          error={error?.fieldErrors?.password?.[0]}
        />
        <Button type="submit" size="lg" className="h-10 w-full" disabled={busy}>
          {pending && <Loader2Icon className="animate-spin" />}
          {pending ? "Signing in" : "Sign in"}
        </Button>
      </form>
      <Card size="sm">
        <CardHeader>
          <CardTitle>Demo logins</CardTitle>
          <CardDescription>Public test accounts. Password for all: {DEMO_PASSWORD}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1">
            {DEMO_LOGINS.map((p) => (
              <li key={p.email}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFill((f) => ({ n: f.n + 1, email: p.email, password: DEMO_PASSWORD }))}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
                  aria-label={`Fill sign-in form with ${p.name}, ${p.role}`}
                >
                  <span className="min-w-0 truncate">{p.email}</span>
                  <span className="shrink-0 text-xs text-muted-foreground capitalize">{p.role}</span>
                </button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <p className="text-center text-sm text-muted-foreground">
        New to NexusFlow?{" "}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
