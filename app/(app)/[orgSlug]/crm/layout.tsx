import { CrmGate } from "@/components/crm/crm-gate";
import { CrmHeaderActions } from "@/components/crm/crm-header";
import { PeekProvider } from "@/components/crm/peek";

export default async function CrmLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ orgSlug: string }>;
}) {
  return (
    <div className="flex h-full flex-col">
      <CrmGate orgSlug={(await params).orgSlug}>
        <CrmHeaderActions />
        <PeekProvider>{children}</PeekProvider>
      </CrmGate>
    </div>
  );
}
