import { CheckCircle2Icon } from "lucide-react";
import { Logo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/app/theme-toggle";

const POINTS = [
  "Projects and kanban boards your whole team can follow",
  "A light CRM that links customers to the work",
  "Roles and permissions that match how you run things",
];

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-svh flex-1 lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[oklch(0.17_0.03_277)] p-12 text-[oklch(0.96_0.01_277)] lg:flex lg:flex-col lg:justify-between">
        <div className="bg-grid absolute inset-0" aria-hidden />
        <div
          className="absolute -top-40 -right-32 size-[34rem] rounded-full bg-[oklch(0.55_0.22_277/0.35)] blur-3xl"
          aria-hidden
        />
        <Logo className="relative text-lg" />
        <div className="relative max-w-md">
          <h2 className="text-[2.5rem] leading-[1.08] font-semibold text-balance">
            Run the whole business from one calm workspace.
          </h2>
          <p className="mt-4 text-base text-[oklch(0.8_0.02_277)]">
            NexusFlow brings projects, tasks, customers and your team together, so nothing slips between tools.
          </p>
          <ul className="mt-8 space-y-3 text-sm">
            {POINTS.map((p) => (
              <li key={p} className="flex items-start gap-2.5 text-[oklch(0.88_0.015_277)]">
                <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-[oklch(0.75_0.16_277)]" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-[oklch(0.7_0.02_277)]">A portfolio project. No payment details needed.</p>
      </aside>
      <div className="relative flex flex-col">
        <div className="flex items-center justify-between p-4 lg:justify-end">
          <Logo className="lg:hidden" />
          <ThemeToggle />
        </div>
        <main className="flex flex-1 items-center justify-center px-4 pb-16 sm:px-8">
          <div className="w-full max-w-sm">{children}</div>
        </main>
      </div>
    </div>
  );
}
