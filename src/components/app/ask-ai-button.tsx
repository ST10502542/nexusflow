"use client";

import { SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { buttonVariants } from "@/components/ui/button";

const noSubscribe = () => () => {};

/** Header entry to the assistant; Ctrl/Cmd+K jumps there from anywhere. */
export function AskAiButton() {
  const router = useRouter();
  const mac = useSyncExternalStore(noSubscribe, () => /mac|iphone|ipad/i.test(navigator.platform), () => false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        router.push("/assistant");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  return (
    <Link href="/assistant" className={buttonVariants({ variant: "outline", size: "sm" })} aria-keyshortcuts="Control+K Meta+K">
      <SparklesIcon className="text-primary" />
      <span className="hidden sm:inline">Ask AI</span>
      <kbd className="hidden rounded border px-1 font-sans text-[10px] text-muted-foreground md:inline">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </Link>
  );
}
