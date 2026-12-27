"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Globe, Plus } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageTitle } from "@/components/app/page-header";
import { listClass } from "@/components/app/section";
import { useShell } from "@/components/app/shell-context";
import { NotReady } from "@/components/crm/not-ready";
import { useSites } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { supportKeys } from "@/lib/support/api";
import { cleanDomain } from "@/lib/support/domains";

/** The websites with a chat. */
export function Sites() {
  const { setUp } = useSupport();
  return (
    <div className="space-y-5">{setUp ? <List /> : <><PageTitle /><NotReady what="Support" migration="0046" /></>}</div>
  );
}

function List() {
  const { activeSlug } = useShell();
  const sites = useSites();
  const [adding, setAdding] = useState(false);
  const add = <Button size="sm" onClick={() => setAdding(true)}><Plus /> Add a website</Button>;
  return (
    <>
      <PageTitle text="Each website has its own chat button, texts and opening hours. What people write comes together under Support." action={add} />
      {sites.isPending ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : sites.isError ? (
        <EmptyState text="The websites couldn't be loaded."><Button variant="outline" onClick={() => void sites.refetch()}>Try again</Button></EmptyState>
      ) : sites.data.length === 0 ? (
        <EmptyState title="Put a chat on your website" text="Add it here and you get one line of code to paste into it.">{add}</EmptyState>
      ) : (
        <ul className={listClass}>
          {sites.data.map((s) => (
            <li key={s.id}>
              <Link href={`/${activeSlug}/settings/support/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted">
                <span aria-hidden className="size-8 shrink-0 rounded-full border" style={{ background: s.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{s.name}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{s.domains.length ? s.domains.join(", ") : "Any website"}{!s.enabled && " · turned off"}</span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding && <Add onClose={() => setAdding(false)} />}
    </>
  );
}

function Add({ onClose }: { onClose: () => void }) {
  const { activeSlug } = useShell();
  const { orgId } = useSupport();
  const qc = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const domain = cleanDomain(address);
    if (address.trim() && !domain) return void toast.error("That doesn't look like a website address. Try example.com.");
    setBusy(true);
    const { data, error } = await createClient().from("support_sites").insert({ org_id: orgId, name: name.trim(), domains: domain ? [domain] : [] }).select("id").single();
    setBusy(false);
    if (error) return void toast.error("The website couldn't be added. Try again.");
    void qc.invalidateQueries({ queryKey: supportKeys.sites(orgId) });
    router.push(`/${activeSlug}/settings/support/${data.id}`);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Globe className="size-4" /> Add a website</DialogTitle><DialogDescription>You can change all of this later.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="site-name">Name</Label><Input id="site-name" autoFocus required maxLength={80} placeholder="Your company" value={name} onChange={(e) => setName(e.target.value)} /><p className="text-xs text-muted-foreground">Visitors see it at the top of the chat.</p></div>
          <div className="space-y-1.5"><Label htmlFor="site-address">Address</Label><Input id="site-address" placeholder="example.com" value={address} onChange={(e) => setAddress(e.target.value)} /><p className="text-xs text-muted-foreground">The chat then only shows there. Leave it empty to allow any website.</p></div>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !name.trim()}>Add website</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
