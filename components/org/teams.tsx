"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { Section, listClass } from "@/components/app/section";
import { accessText, LevelFields, type TeamChoice } from "@/components/org/access-fields";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteTeam, saveTeam } from "@/lib/actions/members";
import { accessOf } from "@/lib/rbac";

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** The teams of the workspace, and which modules each has. */
export function Teams({ orgId, orgSlug, teams, sizes }: {
  orgId: string;
  orgSlug: string;
  teams: TeamChoice[];
  /** How many people are in each. */
  sizes: Map<string, number>;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [editing, setEditing] = useState<TeamChoice | "new" | null>(null);
  const [deleting, setDeleting] = useState<TeamChoice | null>(null);
  const sizeOf = (t: TeamChoice) => sizes.get(t.id) ?? 0;
  return (
    <>
      <Section
        title="Teams"
        count={teams.length}
        action={
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            <Plus /> New team
          </Button>
        }
      >
        {teams.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Make a team such as Support, choose its modules, and put people in it with their Access button.
          </p>
        ) : (
          <ul className={listClass}>
            {teams.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{t.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {people(sizeOf(t))} · {accessText({ role: "member", access: t.access })}
                  </p>
                </div>
                <Button variant="outline" size="sm" aria-label={`Change the team ${t.name}`} onClick={() => setEditing(t)}>
                  Edit
                </Button>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-8" aria-label={`More for the team ${t.name}`}>
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(t)}>
                      Delete team
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {editing && (
        <TeamDialog
          orgId={orgId}
          orgSlug={orgSlug}
          team={editing === "new" ? null : editing}
          size={editing === "new" ? 0 : sizeOf(editing)}
          onClose={() => setEditing(null)}
        />
      )}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the team {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Whoever is in it stays in the workspace and keeps the access they have now.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() =>
                deleting &&
                start(async () => {
                  const { error } = await deleteTeam(deleting.id, orgSlug);
                  if (error) return void toast.error(error);
                  toast.success("Team deleted");
                  router.refresh();
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function TeamDialog({ orgId, orgSlug, team, size, onClose }: {
  orgId: string;
  orgSlug: string;
  team: TeamChoice | null;
  size: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(team?.name ?? "");
  // A new one starts with little: more is given by choice.
  const [access, setAccess] = useState(() =>
    accessOf({ role: "member", access: team?.access ?? { crm: "none", support: "none", design: "none" } }),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{team ? `Team ${team.name}` : "New team"}</DialogTitle>
          <DialogDescription>
            {size > 0
              ? `Changes apply right away to ${people(size)}, except where someone has their own setting.`
              : "Everyone you put in the team gets these modules. Viewers in it can only view them."}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const { error } = await saveTeam(orgId, orgSlug, team?.id ?? null, { name, access });
              if (error) return void toast.error(error);
              toast.success(team ? "Team saved" : "Team made");
              onClose();
              router.refresh();
            });
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="team-name">Name</Label>
            <Input id="team-name" required maxLength={60} autoFocus={!team} placeholder="Support" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <LevelFields access={access} onLevel={(m, level) => setAccess((now) => ({ ...now, [m]: level }))} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              {team ? "Save" : "Make team"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
