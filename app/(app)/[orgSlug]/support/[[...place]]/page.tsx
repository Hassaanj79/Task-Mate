import type { Metadata } from "next";
import { SupportScreen } from "@/components/support/screen";
import { crmSession } from "@/lib/crm/session";

export const metadata: Metadata = { title: "Support" };

export default async function SupportPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  // Not for guests.
  await crmSession((await params).orgSlug);
  return <SupportScreen />;
}
