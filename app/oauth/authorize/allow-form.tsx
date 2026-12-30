"use client";

import { useActionState, useState } from "react";
import { Notice } from "@/components/auth/auth-ui";
import { Button } from "@/components/ui/button";
import { answerApp, switchAccount, type AllowState } from "@/lib/actions/oauth";

type Access = "read" | "write";

export function AllowForm({ request, app, goesTo, email, orgs, before, readOnly }: {
  /** The query this page was opened with. */
  request: string;
  app: string;
  goesTo: string;
  email: string;
  /** `canWrite`: whether this person's apps may change things there. */
  orgs: { id: string; name: string; canWrite: boolean }[];
  /** What this app is connected to already, by workspace. */
  before: Record<string, Access>;
  readOnly: boolean;
}) {
  const [state, action, busy] = useActionState<AllowState, FormData>(answerApp, null);
  const widest = (o: { canWrite: boolean }): Access => (readOnly || !o.canWrite ? "read" : "write");
  const writes = orgs.some((o) => widest(o) === "write");
  // Never guess between workspaces: they can be separate businesses.
  const [chosen, setChosen] = useState<Record<string, Access | undefined>>(() =>
    orgs.length === 1 ? { [orgs[0].id]: before[orgs[0].id] ?? widest(orgs[0]) } : before,
  );
  const count = orgs.filter((o) => chosen[o.id]).length;
  return (
    <>
      {state && <Notice tone="error">{state.error}</Notice>}
      <form action={action} className="space-y-4 text-sm">
        <input type="hidden" name="request" value={request} />
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">
            {orgs.length > 1 ? "Workspaces it may use. Choose as many as you like" : "Workspace"}
          </legend>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {orgs.map((o) => {
              const access = chosen[o.id];
              return (
                <li key={o.id} className="flex min-h-12 items-center gap-2 px-3 has-checked:bg-primary/5">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2.5">
                    <input
                      type="checkbox"
                      name="org"
                      value={o.id}
                      checked={!!access}
                      onChange={(e) => {
                        const next = e.target.checked ? widest(o) : undefined;
                        setChosen((c) => ({ ...c, [o.id]: next }));
                      }}
                      className="size-4 shrink-0 accent-primary"
                    />
                    <span className="truncate font-medium">{o.name}</span>
                  </label>
                  {access && (
                    <select
                      name={`access-${o.id}`}
                      aria-label={`What it may do in ${o.name}`}
                      value={widest(o) === "read" ? "read" : access}
                      onChange={(e) => {
                        const next = e.target.value as Access;
                        setChosen((c) => ({ ...c, [o.id]: next }));
                      }}
                      className="h-8 shrink-0 rounded-md border bg-card px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {widest(o) === "write" && <option value="write">Read and change</option>}
                      <option value="read">Only read</option>
                    </select>
                  )}
                </li>
              );
            })}
          </ul>
          {writes && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Changing covers tasks, comments, documents, CRM records and designs, and sending team chat messages.
            </p>
          )}
        </fieldset>
        <p className="text-xs text-muted-foreground">
          {app} can reach what you can in {count > 1 ? "these workspaces" : "this workspace"}, and acts in your name. Afterwards you go to{" "}
          <strong className="font-semibold break-all text-foreground">{goesTo}</strong>. Only continue if you started this
          yourself. You can disconnect it at any time under Settings, Integrations.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button type="submit" name="answer" value="cancel" variant="outline" size="lg" disabled={busy}>Cancel</Button>
          <Button type="submit" name="answer" value="allow" size="lg" disabled={busy || count === 0}>
            {count > 1 ? `Allow ${count} workspaces` : "Allow"}
          </Button>
        </div>
      </form>
      <form action={switchAccount} className="text-center text-xs text-muted-foreground">
        <input type="hidden" name="request" value={request} />
        Logged in as {email}.{" "}
        <button type="submit" className="font-semibold text-primary">Not you?</button>
      </form>
    </>
  );
}
