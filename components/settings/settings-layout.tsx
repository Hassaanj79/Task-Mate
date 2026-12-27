import { cn } from "@/lib/utils";

/** A page of the settings: one column, in the colour of the page. The left panel lists them all. */
export function SettingsLayout({ wide = false, children }: { wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="relative isolate">
        <div aria-hidden className="tone-wash absolute inset-x-0 top-0 -z-10 h-32" />
        <div className={cn("mx-auto px-4 py-6 md:px-8", wide ? "max-w-4xl" : "max-w-3xl")}>{children}</div>
      </div>
    </div>
  );
}
