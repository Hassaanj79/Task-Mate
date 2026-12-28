"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Globe, Mail, Maximize2, Phone } from "lucide-react";
import { ActivityComposer, ActivityItem } from "@/components/crm/activities";
import { useCrm } from "@/components/crm/crm-context";
import type { FormKind, FormRecord } from "@/components/crm/fields";
import { DealProductsCard } from "@/components/crm/deal-products";
import { Badge } from "@/components/crm/parts";
import { AccountTop } from "@/components/crm/getrepair-account";
import { EditableDetails, LifecycleSelect, phoneLink, StageSelect, webLink } from "@/components/crm/quick-edit";
import { RecordChats } from "@/components/crm/record-chats";
import { RecordTasksCard } from "@/components/crm/record-tasks";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { peek } from "@/lib/actions/crm";
import { chatsWith } from "@/lib/crm/chats-with";
import { aboutRecord } from "@/lib/crm/labels";
import type { RecordTasks } from "@/lib/crm/record-tasks";
import type { Activity, Company, Contact, Deal } from "@/lib/crm/service";

// A record in a panel beside the list or board it was opened from.

const PATH = { company: "companies", contact: "contacts", deal: "deals" };
type Target = { kind: FormKind; id: string };

const Ctx = createContext<(target: Target) => void>(() => {});
export const usePeek = () => useContext(Ctx);

export function PeekProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // It belongs to the page it was opened on, and is gone on the next one.
  const [opened, setOpened] = useState<(Target & { on: string }) | null>(null);
  const target = opened?.on === pathname ? opened : null;
  const open = useCallback((t: Target) => setOpened({ ...t, on: pathname }), [pathname]);
  const close = () => setOpened(null);
  return (
    <Ctx.Provider value={open}>
      {children}
      {/* Not modal: the list stays in use, so the next row can be opened right away. */}
      <Sheet modal={false} open={!!target} onOpenChange={(on) => !on && close()}>
        <SheetContent
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            // While something is being typed, Escape is for that field.
            if ((e.target as HTMLElement).closest("input, textarea, select")) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => {
            // The panel itself, not its close button.
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className="gap-0 overflow-y-auto p-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-[30rem]"
        >
          {target && <Peek key={target.id} kind={target.kind} id={target.id} onClose={close} />}
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  );
}

function Peek({ kind, id, onClose }: Target & { onClose: () => void }) {
  const { orgSlug } = useCrm();
  const [data, setData] = useState<{ record: FormRecord; activities: Activity[]; tasks: RecordTasks | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const reload = () => setRound((n) => n + 1);

  useEffect(() => {
    let current = true;
    void peek(orgSlug, kind, id).then((result) => {
      if (!current) return;
      setError(result.error);
      if (result.error === null) setData(result.data);
    });
    return () => {
      current = false;
    };
  }, [orgSlug, kind, id, round]);

  const about = useMemo(() => data && aboutRecord(kind, data.record), [kind, data]);
  if (!data || !about)
    return (
      <div className="space-y-4 p-5">
        <SheetTitle className="sr-only">Loading</SheetTitle>
        <SheetDescription className="sr-only">Loading the {kind}.</SheetDescription>
        {error ? (
          <p className="pt-10 text-center text-sm text-muted-foreground">{error}</p>
        ) : (
          <>
            <Skeleton className="h-11 w-2/3" />
            <Skeleton className="h-64 w-full" />
          </>
        )}
      </div>
    );

  const { record, activities, tasks } = data;
  const who = chatsWith(kind, record);
  return (
    <>
      <div data-tone={{ company: "orange", contact: "violet", deal: "green" }[kind]} className="tone-wash border-b px-5 pt-5 pb-4">
        <div className="flex items-start gap-3 pr-8">
          <Badge id={record.id} name={record.name} square={kind !== "contact"} size="lg" />
          <div className="min-w-0">
            <SheetTitle className="text-base leading-snug font-semibold break-words">{record.name}</SheetTitle>
            <SheetDescription className="sr-only">Details of this {kind}.</SheetDescription>
            <div className="mt-1">
              {kind === "deal" ? (
                <StageSelect id={id} deal={record as Deal} onSaved={reload} />
              ) : (
                <LifecycleSelect kind={kind} id={id} value={(record as Company).lifecycle} onSaved={reload} />
              )}
            </div>
          </div>
        </div>
        {(record as Partial<Deal>).lost_reason && (
          <p className="mt-3 text-[13px] break-words text-muted-foreground">
            Lost because: <span className="text-foreground">{(record as Deal).lost_reason}</span>
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/${orgSlug}/crm/${PATH[kind]}/${id}`} onClick={onClose}>
              <Maximize2 /> Open full page
            </Link>
          </Button>
          <ReachOut record={record} />
        </div>
      </div>
      <div className="space-y-5 p-5">
        {kind === "company" && <AccountTop facts={(record as Company).getrepair} />}
        <EditableDetails kind={kind} record={record} onSaved={reload} />
        {kind === "deal" && (record as Deal).products && (
          <DealProductsCard plain id={id} products={(record as Deal).products!} onChanged={reload} />
        )}
        {tasks && <RecordTasksCard plain kind={kind} record={record} tasks={tasks} onChanged={reload} />}
        {who && <RecordChats plain who={who} />}
        <ActivityComposer about={about} onDone={reload} />
        <div className="divide-y">
          {activities.map((a) => (
            <ActivityItem key={a.id} activity={a} onChanged={reload} />
          ))}
        </div>
      </div>
    </>
  );
}

/** Call, email and website buttons, for whichever the record has. */
export function ReachOut({ record }: { record: FormRecord }) {
  const { phone, email, domain } = record as Partial<Contact & Company>;
  const web = domain && webLink(domain);
  return (
    <>
      {phone && (
        <Button asChild size="sm" variant="outline">
          <a href={phoneLink(phone)}>
            <Phone /> Call
          </a>
        </Button>
      )}
      {email && (
        <Button asChild size="sm" variant="outline">
          <a href={`mailto:${email}`}>
            <Mail /> Email
          </a>
        </Button>
      )}
      {web && (
        <Button asChild size="sm" variant="outline">
          <a href={web} target="_blank" rel="noreferrer">
            <Globe /> Website
          </a>
        </Button>
      )}
    </>
  );
}
