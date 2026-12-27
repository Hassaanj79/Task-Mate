import { redirect } from "next/navigation";

/** The CRM's settings are with all the others now. */
export default async function OldCrmSettings({ params }: { params: Promise<{ orgSlug: string }> }) {
  redirect(`/${(await params).orgSlug}/settings/crm`);
}
