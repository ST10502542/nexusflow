"use client";

import { TriangleAlertIcon } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";

// Never print error details to the user.
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState
      icon={TriangleAlertIcon}
      title="Something went wrong"
      description="An unexpected error occurred. You can try again."
      action={<Button onClick={reset}>Try again</Button>}
    />
  );
}
