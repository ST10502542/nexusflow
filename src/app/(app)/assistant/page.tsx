import { PageHeader } from "@/components/app/page-header";
import { AssistantChat } from "@/components/assistant/assistant-chat";

export const metadata = { title: "AI Assistant" };

export default function AssistantPage() {
  return (
    <>
      <PageHeader title="AI Assistant" description="Ask about projects, tasks, workload and customers. Read-only, answered from your workspace data." />
      <AssistantChat />
    </>
  );
}
