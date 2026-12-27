"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useShell } from "@/components/app/shell-context";
import { ProjectIcon } from "@/components/project/project-icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { projectTree } from "@/lib/project-tree";

/** Goes straight from one project to another. */
export function ProjectSwitcher({ current }: { current: string }) {
  const { projects, activeSlug } = useShell();
  const tree = projectTree(projects);
  const rows = (parent: string | null, depth: number): React.ReactNode[] =>
    (tree.get(parent) ?? []).flatMap((p) => [
      <DropdownMenuItem key={p.id} asChild className={p.id === current ? "bg-secondary font-semibold" : undefined}>
        <Link href={`/${activeSlug}/projects/${p.id}/board`} style={{ paddingLeft: 8 + depth * 16 }}>
          <ProjectIcon icon={p.icon} className="size-4 shrink-0" style={{ color: p.color ?? undefined }} />
          <span className="truncate">{p.name}</span>
        </Link>
      </DropdownMenuItem>,
      ...rows(p.id, depth + 1),
    ]);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Go to another project">
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60dvh] w-64 overflow-y-auto">
        {rows(null, 0)}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`/${activeSlug}/projects`}>All projects</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
