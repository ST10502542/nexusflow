import { SearchXIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function AppNotFound() {
  return (
    <EmptyState
      icon={SearchXIcon}
      title="This item no longer exists"
      description="It may have been deleted, or you may not have access to it."
      action={
        <Link href="/dashboard" className={buttonVariants()}>
          Back to dashboard
        </Link>
      }
    />
  );
}
