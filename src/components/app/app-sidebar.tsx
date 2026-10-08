"use client";

import {
  ActivityIcon,
  ContactIcon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  SparklesIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/app/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";

// `ready: false` items are placeholders until their slice ships; flip the flag then.
const NAV: { label: string; href: string; icon: LucideIcon; ready: boolean; ai?: boolean }[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboardIcon, ready: true },
  { label: "AI Assistant", href: "/assistant", icon: SparklesIcon, ready: false, ai: true },
  { label: "Projects", href: "/projects", icon: FolderKanbanIcon, ready: false },
  { label: "My Tasks", href: "/my-tasks", icon: ListChecksIcon, ready: false },
  { label: "Customers", href: "/customers", icon: ContactIcon, ready: false },
  { label: "Team", href: "/team", icon: UsersIcon, ready: false },
  { label: "Activity", href: "/activity", icon: ActivityIcon, ready: false },
];

export function AppSidebar() {
  const pathname = usePathname();
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border px-4">
        <Link href="/dashboard" aria-label="NexusFlow home">
          <Logo />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map(({ label, href, icon: Icon, ready, ai }) => (
                <SidebarMenuItem key={href}>
                  {ready ? (
                    <SidebarMenuButton
                      tooltip={label}
                      isActive={pathname === href || pathname.startsWith(`${href}/`)}
                      render={<Link href={href} />}
                    >
                      <Icon />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  ) : (
                    <>
                      <SidebarMenuButton tooltip={`${label} (coming soon)`} disabled aria-disabled>
                        <Icon className={ai ? "text-primary" : undefined} />
                        <span>{label}</span>
                      </SidebarMenuButton>
                      <SidebarMenuBadge className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                        Soon
                      </SidebarMenuBadge>
                    </>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
