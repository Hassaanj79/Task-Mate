import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { inkOn } from "@/lib/support/color";
import type { SiteConfig } from "@/lib/support/types";

export function HelpFrame({ site, siteKey, children }: { site: SiteConfig; siteKey: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header style={{ background: site.color, color: inkOn(site.color) }}>
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-5">
          <Link href={`/h/${siteKey}`} className="font-semibold">{site.name} help</Link>
          <a href={`/m/${siteKey}`} className="flex h-9 items-center gap-2 rounded-lg bg-black/10 px-3 text-sm font-medium hover:bg-black/20"><MessageCircle className="size-4" /> Write to us</a>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">{children}</main>
    </div>
  );
}
