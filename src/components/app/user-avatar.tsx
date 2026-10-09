import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export function initials(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? "?") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

/** Initials avatar; the tint is derived from the name so the same person always looks the same. */
const TINTS = [
  "bg-violet-100 text-violet-800 dark:bg-violet-500/25 dark:text-violet-200",
  "bg-sky-100 text-sky-800 dark:bg-sky-500/25 dark:text-sky-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200",
  "bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-500/25 dark:text-rose-200",
];

export function UserAvatar({ name, size = "sm" }: { name: string; size?: "default" | "sm" | "lg" }) {
  const tint = TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
  return (
    <Avatar size={size} title={name}>
      <AvatarFallback className={`${tint} text-[10px] font-semibold`}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}
