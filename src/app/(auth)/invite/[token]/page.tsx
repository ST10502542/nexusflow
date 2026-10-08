import Link from "next/link";
import { AcceptInviteForm, InviteSignOut } from "@/components/forms/accept-invite-form";
import { buttonVariants } from "@/components/ui/button";
import { requireCtx } from "@/server/context";
import { getInviteState } from "@/server/services/invites";

export const metadata = { title: "Accept invite" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const signedIn = await requireCtx().then(
    () => true,
    () => false,
  );
  if (signedIn) {
    return (
      <div className="space-y-6">
        <h1 className="text-[1.75rem] leading-9 font-semibold">Sign out to accept this invite</h1>
        <p className="text-sm text-muted-foreground">You are signed in to another account. Sign out, then open the invite link again.</p>
        <InviteSignOut />
      </div>
    );
  }
  const invite = getInviteState(token);
  if (invite.state === "invalid") {
    return (
      <div className="space-y-6">
        <h1 className="text-[1.75rem] leading-9 font-semibold">This invite is no longer valid</h1>
        <p className="text-sm text-muted-foreground">It may have expired, been used, or been revoked. Ask your admin for a new link.</p>
        <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Go to sign in
        </Link>
      </div>
    );
  }
  return <AcceptInviteForm token={token} workspaceName={invite.workspaceName} role={invite.role} />;
}
