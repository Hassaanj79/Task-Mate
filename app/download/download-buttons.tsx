"use client";

import { useEffect, useState } from "react";
import { Download, Apple, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DOWNLOADS,
  ALL_RELEASES,
  detectOS,
  type DownloadKind,
} from "@/lib/downloads";

function OsIcon({ kind }: { kind: DownloadKind }) {
  if (kind.startsWith("mac")) return <Apple className="size-[18px]" />;
  if (kind === "win") return <Monitor className="size-[18px]" />;
  return <Download className="size-[18px]" />;
}

export function DownloadButtons() {
  // Default to Mac for SSR; refine on mount once UA is known.
  const [primary, setPrimary] = useState<DownloadKind>("mac-arm");
  const [isMac, setIsMac] = useState(true);

  useEffect(() => {
    // UA is only available post-mount; reading it during render would cause a
    // server/client hydration mismatch. This one-time sync is intentional.
    const d = detectOS(navigator.userAgent);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrimary(d.primary);
    setIsMac(d.isMac);
  }, []);

  const main = DOWNLOADS[primary];

  return (
    <div className="flex flex-col items-center gap-3">
      <Button asChild size="lg" className="h-12 px-7 text-base">
        <a href={main.url} download>
          <OsIcon kind={primary} />
          {main.label}
        </a>
      </Button>

      <p className="text-xs text-muted-foreground">
        {main.note}
        {isMac && (
          <>
            {" · "}
            <a
              href={DOWNLOADS["mac-intel"].url}
              download
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Intel Mac
            </a>
          </>
        )}
      </p>

      <a
        href={ALL_RELEASES}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
      >
        Other platforms & all versions
      </a>
    </div>
  );
}
