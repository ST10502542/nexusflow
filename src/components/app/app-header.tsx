import { BellIcon } from "lucide-react";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { UserMenu } from "@/components/app/user-menu";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

export function AppHeader({
  workspaceName,
  userName,
  role,
}: {
  workspaceName: string;
  userName: string;
  role: string;
}) {
  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <SidebarTrigger aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="mx-1 h-4" />
      <span className="min-w-0 truncate text-sm font-medium" title={workspaceName}>
        {workspaceName}
      </span>
      <div className="ml-auto flex items-center gap-1">
        {/* Placeholder: the live notification bell arrives with SLICE-2 */}
        <Button variant="ghost" size="icon" aria-label="Notifications">
          <BellIcon />
        </Button>
        <ThemeToggle />
        <UserMenu name={userName} role={role} />
      </div>
    </header>
  );
}
