import { ClipboardList } from "lucide-react";
import { Topbar } from "@/components/app/topbar";

export default function FormsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <Topbar title="Forms" icon={<ClipboardList className="size-[19px] text-muted-foreground" />} />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
