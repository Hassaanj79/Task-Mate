import type { Metadata } from "next";
import { SupportScreen } from "@/components/support/screen";
import { requireModule } from "@/lib/auth";

export const metadata: Metadata = { title: "Support" };

export default async function SupportPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "support");
  return <SupportScreen />;
}
