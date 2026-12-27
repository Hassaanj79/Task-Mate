import { redirect } from "next/navigation";

/** The home page is arranged on the page itself. */
export default async function HomeSettings({ params }: { params: Promise<{ orgSlug: string }> }) {
  redirect(`/${(await params).orgSlug}/crm?edit=all`);
}
