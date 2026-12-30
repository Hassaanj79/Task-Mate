"use client";

import { PageTitle } from "@/components/app/page-header";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Bot, Check, Code2, Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createApiKey, deleteApiKey } from "@/lib/actions/api-keys";
import { APP_NAME } from "@/lib/brand";
import { displayName, relativeTime } from "@/lib/format";

export type ApiKeyRow = {
  id: string;
  name: string;
  prefix: string;
  can_write: boolean;
  created_at: string;
  last_used_at: string | null;
  creator: { full_name: string | null; email: string } | null;
};

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed");
    }
  }
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <div className="relative">
        <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-3 pr-12 text-xs leading-relaxed">
          {text}
        </pre>
        <button
          onClick={copy}
          aria-label={`Copy: ${label}`}
          className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-md border bg-background text-muted-foreground transition hover:text-foreground"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      </div>
    </div>
  );
}

export function IntegrationsSettings({
  orgId,
  orgSlug,
  appUrl,
  keys,
  apps,
  isAdmin,
  canWriteKeys,
  missing,
}: {
  orgId: string;
  orgSlug: string;
  appUrl: string;
  /** Everyone's for admins, else your own. null when the database isn't ready. */
  keys: ApiKeyRow[] | null;
  /** Apps people signed in to: everyone's for admins, else your own. null when the database isn't ready. */
  apps: ApiKeyRow[] | null;
  isAdmin: boolean;
  /** Whether this person's keys and apps may change things, not only read. */
  canWriteKeys: boolean;
  missing: string[];
}) {
  const [newKey, setNewKey] = useState<string | null>(null);
  const shownKey = newKey ?? "YOUR_API_KEY";
  const mcpUrl = `${appUrl}/api/mcp`;

  return (
    <div className="space-y-10">
      <PageTitle
        text={
          canWriteKeys
            ? "Connect AI assistants such as Claude by signing in, or your other apps with a key."
            : "Connect AI assistants such as Claude by signing in, or your other apps with a key. Yours can only read, not make changes."
        }
      />

      {missing.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-warning/30 bg-warning-muted p-3 text-sm text-warning"
        >
          Not everything here is ready yet. Still to do: {missing.join(", and ")}.
        </div>
      )}

      {apps && <ConnectedApps orgSlug={orgSlug} apps={apps} mcpUrl={mcpUrl} everyone={isAdmin} />}

      {keys && (
        <ApiKeys
          orgId={orgId}
          orgSlug={orgSlug}
          keys={keys}
          canWrite={canWriteKeys}
          newKey={newKey}
          onCreated={setNewKey}
        />
      )}

      {keys && <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Code2 className="size-4" /> REST API
        </h2>
        <p className="text-sm text-muted-foreground">
          Send customers from your admin panel, and read and change tasks and the CRM. The documentation explains it step
          by step and opens without signing in, so you can share it with a developer.
        </p>
        <Button asChild variant="outline">
          <a href="/developers" target="_blank" rel="noreferrer">
            <BookOpen /> Open the API documentation
          </a>
        </Button>
        <CopyBlock
          label="Open tasks, most urgent first"
          text={`curl "${appUrl}/api/v1/tasks?status=open&sort=priority" \\
  -H "Authorization: Bearer ${shownKey}"`}
        />
        {canWriteKeys && <CopyBlock
          label="Create a task"
          text={`curl -X POST "${appUrl}/api/v1/tasks" \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"project_id": "PROJECT_ID", "title": "Call the supplier", "priority": "high", "assignees": ["me"]}'`}
        />}
        {canWriteKeys && <CopyBlock
          label="From your admin panel: a customer's plan and status, shown in the CRM and in Support. Send it whenever they change"
          text={`curl -X POST "${appUrl}/api/v1/crm/customers" \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"account_id": "ACCOUNT_ID", "email": "ann@example.com", "name": "Ann Lee", "company": "Lee Repairs", "plan": "Pro", "status": "active", "details": {"mrr": 99}}'`}
        />}
      </section>}

      {keys && <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Bot className="size-4" /> MCP with a key
        </h2>
        <p className="text-sm text-muted-foreground">
          For assistants that can&apos;t sign in, and for scripts. A read-only key can only look things up.
        </p>
        <CopyBlock
          label="Claude Code"
          text={`claude mcp add --transport http getrepair-tasks ${mcpUrl} \\
  --header "Authorization: Bearer ${shownKey}"`}
        />
        <CopyBlock
          label="Cursor (.cursor/mcp.json)"
          text={JSON.stringify(
            {
              mcpServers: {
                "getrepair-tasks": {
                  url: mcpUrl,
                  headers: { Authorization: `Bearer ${shownKey}` },
                },
              },
            },
            null,
            2,
          )}
        />
        <CopyBlock
          label="Then ask"
          text={`Use ${APP_NAME}. Get my next task, do it, comment what you did, then complete it.`}
        />
      </section>}
    </div>
  );
}

function ConnectedApps({ orgSlug, apps, mcpUrl, everyone }: {
  orgSlug: string;
  apps: ApiKeyRow[];
  mcpUrl: string;
  everyone: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ending, setEnding] = useState<ApiKeyRow | null>(null);
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Bot className="size-4" /> Claude and other assistants
      </h2>
      <p className="text-sm text-muted-foreground">
        In Claude, open Settings, then Connectors, choose to add a custom connector and paste this address. Claude opens
        this app, where you choose one or more of your workspaces and whether it may make changes in each. No key needed. To
        add a workspace later, disconnect the connector in Claude, connect it again and choose them all.
      </p>
      <CopyBlock label="Address for the connector" text={mcpUrl} />
      <CopyBlock label="Claude Code: run this, then sign in with /mcp" text={`claude mcp add --transport http getrepair-tasks ${mcpUrl}`} />
      {apps.length > 0 && (
        <>
          <h3 className="pt-1 text-xs font-semibold text-muted-foreground">Connected{everyone ? ", by anyone in the workspace" : ""}</h3>
          <ul className="divide-y rounded-lg border">
            {apps.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium">
                    <span className="truncate">{a.name}</span>
                    <Badge variant="outline">{a.can_write ? "Read and write" : "Read only"}</Badge>
                  </p>
                  <p className="truncate text-sm text-muted-foreground" suppressHydrationWarning>
                    {displayName(a.creator)} · Connected {relativeTime(a.created_at)} ·{" "}
                    {a.last_used_at ? `Used ${relativeTime(a.last_used_at)}` : "Never used"}
                  </p>
                </div>
                <Button variant="outline" size="sm" aria-label={`Disconnect ${a.name}`} disabled={pending} onClick={() => setEnding(a)}>
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <AlertDialog open={ending !== null} onOpenChange={(open) => !open && setEnding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect “{ending?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>It loses access to this workspace right away. Other workspaces it is connected to stay connected. {displayName(ending?.creator ?? null)} can connect it again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                ending &&
                start(async () => {
                  const { error } = await deleteApiKey(ending.id, orgSlug);
                  if (error) return void toast.error(error);
                  toast.success("Disconnected");
                  router.refresh();
                })
              }
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function ApiKeys({
  orgId,
  orgSlug,
  keys,
  canWrite,
  newKey,
  onCreated,
}: {
  orgId: string;
  orgSlug: string;
  keys: ApiKeyRow[];
  canWrite: boolean;
  newKey: string | null;
  onCreated: (key: string | null) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [access, setAccess] = useState("read");
  const [deleting, setDeleting] = useState<ApiKeyRow | null>(null);

  function create() {
    start(async () => {
      const res = await createApiKey(orgId, orgSlug, { name, canWrite: access === "write" });
      if (res.error !== null) {
        toast.error(res.error);
        return;
      }
      onCreated(res.key);
      setName("");
      router.refresh();
    });
  }

  function remove(key: ApiKeyRow) {
    start(async () => {
      const res = await deleteApiKey(key.id, orgSlug);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      if (newKey?.startsWith(key.prefix)) onCreated(null);
      toast.success("Key deleted");
      router.refresh();
    });
  }

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <KeyRound className="size-4" /> API keys
      </h2>
      <p className="text-sm text-muted-foreground">
        A key acts as you, in this workspace only, and reaches the modules you have. Use one per app, so you can delete it
        without breaking the others. Never put a key in a web page or a public repository.
      </p>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Which app is it for?"
          aria-label="Key name"
          maxLength={60}
          required
          className="min-w-48 flex-1"
        />
        <Select value={access} onValueChange={setAccess}>
          <SelectTrigger aria-label="Access" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="read">Read only</SelectItem>
            {canWrite && <SelectItem value="write">Read and write</SelectItem>}
          </SelectContent>
        </Select>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" />}
          Create key
        </Button>
      </form>

      {newKey && (
        <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
          <CopyBlock label="Copy your key now. It won't be shown again." text={newKey} />
        </div>
      )}

      {keys.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  <span className="truncate">{k.name}</span>
                  <Badge variant="outline">{k.can_write ? "Read and write" : "Read only"}</Badge>
                </p>
                <p className="truncate text-sm text-muted-foreground" suppressHydrationWarning>
                  <code className="text-xs">{k.prefix}…</code> · {displayName(k.creator)} ·{" "}
                  {k.last_used_at ? `Used ${relativeTime(k.last_used_at)}` : "Never used"}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Delete ${k.name}`}
                disabled={pending}
                onClick={() => setDeleting(k)}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Anything using this key stops working right away. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleting && remove(deleting)}>
              Delete key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
