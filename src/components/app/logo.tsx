import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-primary to-[oklch(0.62_0.2_300)] shadow-[inset_0_1px_0_oklch(1_0_0/0.25),0_1px_2px_oklch(0.3_0.1_277/0.4)]",
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4 text-primary-foreground"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 18V6l12 12V6" />
      </svg>
    </span>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <LogoMark />
      <span className="group-data-[collapsible=icon]:hidden">NexusFlow</span>
    </span>
  );
}
