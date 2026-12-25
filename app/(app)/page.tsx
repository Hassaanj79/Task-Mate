import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CreateFirstOrg } from "@/components/org/create-first-org";

// Root of the app: send the user to their first workspace, or onboard.
export default async function AppHome() {
  const orgs = await getUserOrgs();
  if (orgs.length > 0) redirect(`/${orgs[0].slug}`);

  // Invited, but they arrived without the invitation link. RLS only shows
  // invitations addressed to them.
  const supabase = await createClient();
  const { data: invite } = await supabase
    .from("invitations")
    .select("token")
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (invite) redirect(`/invite/${invite.token}`);

  return <CreateFirstOrg />;
}
