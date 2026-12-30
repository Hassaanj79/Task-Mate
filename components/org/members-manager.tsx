"use client";

import { PageTitle } from "@/components/app/page-header";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, MoreHorizontal, Copy, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  inviteMember,
  revokeInvite,
  changeMemberAccess,
  removeMember,
} from "@/lib/actions/members";
import { AccessFields, accessText, useAccess, type TeamChoice } from "@/components/org/access-fields";
import { Teams } from "@/components/org/teams";
import { ROLE_LABEL } from "@/lib/rbac";
import { initials, displayName } from "@/lib/format";
import { toast } from "sonner";
import type { Invitation, ModuleAccess, OrgRole, Profile } from "@/lib/database.types";

type Member = {
  id: string;
  role: OrgRole;
  access: ModuleAccess;
  team_id?: string | null;
  own_access?: ModuleAccess;
  user_id: string;
  profile: Profile;
};

export function MembersManager({
  orgId,
  orgSlug,
  currentUserId,
  currentRole,
  members,
  invites,
  teams,
  sendsEmail,
}: {
  orgId: string;
  orgSlug: string;
  currentUserId: string;
  currentRole: OrgRole;
  members: Member[];
  invites: Invitation[];
  /** null where the database doesn't have them yet. */
  teams: TeamChoice[] | null;
  /** Whether invitations go out by email, or the link has to be shared. */
  sendsEmail: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [changing, setChanging] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const isOwner = currentRole === "owner";
  const sizes = new Map<string, number>();
  for (const m of members) if (m.team_id) sizes.set(m.team_id, (sizes.get(m.team_id) ?? 0) + 1);
  /** Their team, if any, and what they have. */
  const summary = (who: Pick<Member, "role" | "access" | "team_id" | "own_access">) => {
    const team = teams?.find((t) => t.id === who.team_id);
    const own = Object.keys(who.own_access ?? {}).length > 0;
    return `${team ? `${team.name} team${own ? ", with exceptions" : ""} · ` : ""}${accessText(who)}`;
  };

  function run(fn: () => Promise<{ error: string | null }>, ok: string) {
    start(async () => {
      const res = await fn();
      if (res?.error) toast.error(res.error);
      else {
        toast.success(ok);
        router.refresh();
      }
    });
  }

  function sendAgain(inv: Invitation) {
    start(async () => {
      const res = await inviteMember(orgId, orgSlug, inv);
      reportInvite(res, inv.email);
      if (!res.error) router.refresh();
    });
  }

  function copyInviteLink(token: string) {
    const url = `${window.location.origin}/invite/${token}`;
    navigator.clipboard.writeText(url);
    toast.success("Invite link copied");
  }

  return (
    <div className="space-y-8">
      <PageTitle
        text="Who is in this workspace, and what each of them can see and change."
        action={
          <Button size="sm" onClick={() => setInviteOpen(true)}>
            <Plus className="size-4" /> Invite
          </Button>
        }
      />

      {/* Members list */}
      <div className="divide-y rounded-xl border bg-card">
        {members.map((m) => {
          const isSelf = m.user_id === currentUserId;
          // Only an owner changes or removes an owner.
          const may = !isSelf && (isOwner || m.role !== "owner");
          return (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar className="size-9">
                <AvatarImage src={m.profile?.avatar_url ?? undefined} />
                <AvatarFallback person={m.user_id} className="text-xs">
                  {initials(m.profile?.full_name, m.profile?.email)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">
                    {displayName(m.profile)}
                  </span>
                  {isSelf && <Badge variant="outline">You</Badge>}
                </div>
                <p className="truncate text-sm text-muted-foreground">
                  {m.profile?.email}
                </p>
                <p className="truncate text-xs text-muted-foreground" title={summary(m)}>
                  {summary(m)}
                </p>
              </div>
              <Badge variant="secondary">
                {ROLE_LABEL[m.role]}
              </Badge>
              {may && (
                <>
                  <Button variant="outline" size="sm" onClick={() => setChanging(m)} aria-label={`Change the access of ${displayName(m.profile)}`}>
                    Access
                  </Button>
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`More for ${displayName(m.profile)}`}>
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-52">
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(m)}>
                        Remove from workspace
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
            </div>
          );
        })}
      </div>

      {teams && <Teams orgId={orgId} orgSlug={orgSlug} teams={teams} sizes={sizes} />}

      {/* Pending invites */}
      {invites.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Pending invitations
          </h2>
          <div className="divide-y rounded-lg border">
            {invites.map((inv) => (
              <div key={inv.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{inv.email}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    Invited as {ROLE_LABEL[inv.role]} · {summary(inv)}
                    {new Date(inv.expires_at) < new Date() && " · Expired"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => sendAgain(inv)}
                >
                  <Send className="size-4" /> {sendsEmail ? "Send again" : "Renew"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copyInviteLink(inv.token)}
                >
                  <Copy className="size-4" /> Copy link
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label="Revoke invitation"
                  onClick={() =>
                    run(() => revokeInvite(inv.id, orgSlug), "Invitation revoked")
                  }
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {inviteOpen && (
        <InviteDialog onClose={() => setInviteOpen(false)} orgId={orgId} orgSlug={orgSlug} teams={teams} sendsEmail={sendsEmail} />
      )}
      {changing && (
        <AccessDialog member={changing} teams={teams} orgSlug={orgSlug} isOwner={isOwner} onClose={() => setChanging(null)} />
      )}
      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {displayName(removing?.profile)}?</AlertDialogTitle>
            <AlertDialogDescription>
              They lose access to this workspace right away, and so do the API keys and apps they added. What they made stays.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => removing && run(() => removeMember(removing.id, orgSlug), "Member removed")}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function reportInvite(
  res: Awaited<ReturnType<typeof inviteMember>>,
  email: string,
) {
  if (res.error) toast.error(res.error);
  else if (res.email === "sent") toast.success(`Invitation emailed to ${email}`);
  else if (res.email === "failed")
    toast.warning("The invitation is ready, but the email couldn't be sent. Copy the link and share it.");
  else toast.success("Invitation ready. Copy the link and share it.");
}

function AccessDialog({ member, teams, orgSlug, isOwner, onClose }: { member: Member; teams: TeamChoice[] | null; orgSlug: string; isOwner: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const access = useAccess(member, teams);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Access of {displayName(member.profile)}</DialogTitle>
          <DialogDescription>Changes apply right away.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const { error } = await changeMemberAccess(member.id, orgSlug, access.chosen);
              if (error) return void toast.error(error);
              toast.success("Access saved");
              onClose();
              router.refresh();
            });
          }}
          className="space-y-4"
        >
          <AccessFields value={access} isOwner={isOwner} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InviteDialog({ onClose, orgId, orgSlug, teams, sendsEmail }: { teams: TeamChoice[] | null; onClose: () => void; orgId: string; orgSlug: string; sendsEmail: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [email, setEmail] = useState("");
  const access = useAccess({ role: "member" }, teams);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite a teammate</DialogTitle>
          <DialogDescription>
            {sendsEmail
              ? "We'll email them a link to join this workspace with the access you choose."
              : "They'll join this workspace with the access you choose. Copy the invite link and share it with them."}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await inviteMember(orgId, orgSlug, { email, ...access.chosen });
              reportInvite(res, email);
              if (res.error) return;
              onClose();
              router.refresh();
            });
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email" type="email" placeholder="teammate@company.com" required autoFocus
              value={email} onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <AccessFields value={access} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              {sendsEmail ? "Send invitation" : "Create invitation"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
