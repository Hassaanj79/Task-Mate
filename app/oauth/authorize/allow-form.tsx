"use client";

import { useActionState } from "react";
import { Notice } from "@/components/auth/auth-ui";
import { Button } from "@/components/ui/button";
import { answerApp, switchAccount, type AllowState } from "@/lib/actions/oauth";

export function AllowForm({ request, app, goesTo, email, orgs, readOnly }: {
  /** The query this page was opened with. */
  request: string;
  app: string;
  goesTo: string;
  email: string;
  orgs: { id: string; name: string }[];
  readOnly: boolean;
}) {
  const [state, action, busy] = useActionState<AllowState, FormData>(answerApp, null);
  const option = "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5";
  return (
    <>
      {state && <Notice tone="error">{state.error}</Notice>}
      <form action={action} className="space-y-4 text-sm">
        <input type="hidden" name="request" value={request} />
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium">Workspace</span>
          <select name="org" className="h-10 w-full rounded-lg border bg-card px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-[13px] font-medium">It may</legend>
          {!readOnly && (
            <label className={option}>
              <input type="radio" name="access" value="write" defaultChecked className="mt-0.5 accent-primary" />
              <span>
                <span className="block font-medium">Read and make changes</span>
                <span className="block text-xs text-muted-foreground">Add and change tasks, comments and CRM records, and send team chat messages.</span>
              </span>
            </label>
          )}
          <label className={option}>
            <input type="radio" name="access" value="read" defaultChecked={readOnly} className="mt-0.5 accent-primary" />
            <span>
              <span className="block font-medium">Only read</span>
              <span className="block text-xs text-muted-foreground">Look things up, change nothing.</span>
            </span>
          </label>
        </fieldset>
        <p className="text-xs text-muted-foreground">
          {app} can reach what you can in this workspace, and acts in your name. Afterwards you go to{" "}
          <strong className="font-semibold break-all text-foreground">{goesTo}</strong>. Only continue if you started this
          yourself. You can disconnect it at any time under Settings, Integrations.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button type="submit" name="answer" value="cancel" variant="outline" size="lg" disabled={busy}>Cancel</Button>
          <Button type="submit" name="answer" value="allow" size="lg" disabled={busy}>Allow</Button>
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
