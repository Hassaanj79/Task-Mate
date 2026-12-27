"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { useMenuItem } from "@/components/app/modules";
import { ToneIcon } from "@/components/app/tone-icon";
import { cn } from "@/lib/utils";

type TitleProps = {
  /** Left out, a page is called what the menu calls it, with the same icon. */
  title?: React.ReactNode;
  icon?: LucideIcon;
  /** One line on what the page is for. */
  text?: React.ReactNode;
  /** The list this page is one of. */
  back?: { href: string; label: string };
  /** Right after the title, such as a badge. */
  after?: React.ReactNode;
  /** The page it's for; the current one if left out. */
  path?: string;
};

function Title({ title, icon, text, back, after, path }: TitleProps) {
  const here = usePathname();
  const item = useMenuItem(path ?? here);
  const Icon = icon ?? item?.icon;
  return (
    <div className={cn("flex max-w-full min-w-0 gap-3", text ? "items-start" : "items-center")}>
      {Icon && <ToneIcon icon={Icon} className="size-8 [&_svg]:size-4.5" />}
      <div className="min-w-0">
        <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {back && (
            <Link href={back.href} className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
              {back.label} <span aria-hidden className="ml-1 opacity-60">/</span>
            </Link>
          )}
          <h1 className="max-w-full truncate text-lg font-semibold tracking-[-0.02em]">{title ?? item?.label}</h1>
          {after}
        </div>
        {text && <p className="max-w-[70ch] text-[13px] text-pretty text-muted-foreground">{text}</p>}
      </div>
    </div>
  );
}

/** The band along the top of a page, in its colour: what it is, and what can be done here. */
export function PageHeader({
  nav,
  action,
  children,
  inside = false,
  ...title
}: TitleProps & {
  /** Below the header of a project, which already says where you are: only what can be done here. */
  inside?: boolean;
  /** Between the title and the buttons: tabs or views. */
  nav?: React.ReactNode;
  action?: React.ReactNode;
  /** A second row, such as filters. */
  children?: React.ReactNode;
}) {
  return (
    <header className={cn("shrink-0 space-y-3 border-b px-3 md:px-5", inside ? "py-2" : "tone-wash py-3")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {inside && !title.back ? (
          <>
            <h1 className="sr-only">{title.title}</h1>
            {title.text && <p className="text-[13px] text-muted-foreground">{title.text}</p>}
          </>
        ) : (
          <Title {...title} />
        )}
        {nav && <div className="-mx-1 flex max-w-full min-w-0 items-center gap-1 overflow-x-auto px-1">{nav}</div>}
        {action && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{action}</div>}
      </div>
      {children}
    </header>
  );
}

/** The same title without the band, for pages that are one column, such as the settings. */
export function PageTitle({ action, ...title }: TitleProps & { action?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        <Title {...title} />
      </div>
      {action}
    </header>
  );
}

const WIDTH = { narrow: "max-w-3xl", list: "max-w-5xl", wide: "max-w-6xl", full: "max-w-7xl" };

/** What's below the header: scrolls, with the same margins on every page. */
export function PageBody({ width = "list", className, children }: {
  width?: keyof typeof WIDTH;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
      <div className={cn("mx-auto w-full space-y-5", WIDTH[width], className)}>{children}</div>
    </div>
  );
}
