import { FileText } from "lucide-react";
import { Topbar } from "@/components/app/topbar";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <Topbar title="Docs" icon={<FileText className="size-[19px] text-muted-foreground" />} />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
