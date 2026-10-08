import { AppHeader } from "@/components/app/app-header";
import { AppSidebar } from "@/components/app/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { requirePageCtx } from "@/server/context";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await requirePageCtx();
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <AppHeader workspaceName={ctx.workspaceName} userName={ctx.userName} role={ctx.role} />
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-8 p-4 md:p-8">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
