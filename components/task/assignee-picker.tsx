"use client";

import { Check, UserPlus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssigneeAvatar, AvatarStack } from "@/components/task/task-bits";
import { displayName } from "@/lib/format";
import type { Profile } from "@/lib/database.types";

// Pick any number of assignees. The menu stays open while toggling.
export function AssigneePicker({
  value,
  members,
  onToggle,
  disabled = false,
  showNames = false,
}: {
  value: string[];
  members: Profile[];
  onToggle: (userId: string, attach: boolean) => void;
  disabled?: boolean;
  showNames?: boolean;
}) {
  const assigned = value
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is Profile => Boolean(m));
  // Still assigned but no longer in the workspace: offer a way to remove them.
  const former = value.filter((id) => !members.some((m) => m.id === id));
  const names = [
    ...assigned.map((m) => displayName(m)),
    ...former.map(() => "Former member"),
  ].join(", ");

  const face = (
    <>
      {assigned.length > 0 ? (
        <AvatarStack profiles={assigned} max={showNames ? 3 : 2} />
      ) : (
        <span className="flex size-6 items-center justify-center rounded-full border border-dashed text-muted-foreground">
          <UserPlus className="size-3" />
        </span>
      )}
      {showNames && (
        <span className={names ? "truncate" : "text-muted-foreground"}>
          {names || "Unassigned"}
        </span>
      )}
    </>
  );

  if (disabled)
    return <span className="flex min-w-0 items-center gap-2 text-sm">{face}</span>;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={names ? `Assignees: ${names}` : "Assign"}
          aria-label={names ? `Assignees: ${names}` : "Assign"}
          className="flex min-w-0 items-center gap-2 rounded-full text-left text-sm transition hover:opacity-80"
        >
          {face}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={showNames ? "start" : "end"} className="max-h-72 w-56">
        <DropdownMenuLabel>Assignees</DropdownMenuLabel>
        {members.map((m) => {
          const on = value.includes(m.id);
          return (
            <DropdownMenuItem
              key={m.id}
              role="menuitemcheckbox"
              aria-checked={on}
              onSelect={(e) => {
                e.preventDefault();
                onToggle(m.id, !on);
              }}
            >
              <AssigneeAvatar profile={m} />
              <span className="grow truncate">{displayName(m)}</span>
              {on && <Check className="size-4" />}
            </DropdownMenuItem>
          );
        })}
        {former.map((id) => (
          <DropdownMenuItem
            key={id}
            onSelect={(e) => {
              e.preventDefault();
              onToggle(id, false);
            }}
          >
            <span className="grow truncate text-muted-foreground">Former member</span>
            <Check className="size-4" />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
