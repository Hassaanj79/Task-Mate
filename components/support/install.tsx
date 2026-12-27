"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleCheck, Copy, Eye, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Box } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { relativeTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { callSupport, supportKeys } from "@/lib/support/api";
import type { Site } from "@/lib/support/types";

function Code({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      toast.error("Copying didn't work. Select the text instead.");
    }
  }
  return (
    <div className="relative">
      <pre tabIndex={0} aria-label={label} className="overflow-x-auto rounded-lg border bg-muted p-3 pr-24 font-mono text-[12.5px] leading-relaxed">{text}</pre>
      <Button type="button" variant="outline" size="xs" className="absolute top-2 right-2" onClick={() => void copy()}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}</Button>
    </div>
  );
}

const PLACES: { id: string; label: string; how: string; code?: (app: string, key: string) => string }[] = [
  { id: "any", label: "Any website", how: "Paste it into every page, right before </body>." },
  { id: "wordpress", label: "WordPress", how: "Paste it into the footer box of a plugin for custom code, such as WPCode. If you use a caching plugin, clear its cache afterwards." },
  { id: "shopify", label: "Shopify", how: "In your admin, go to Online Store, then Themes, and choose Edit code. Open layout/theme.liquid, paste it right before </body> and save." },
  { id: "webflow", label: "Webflow, Wix, Squarespace", how: "Look for custom code or code injection in the settings of the website, and paste it into the footer part. Publish the website afterwards. Some plans don't include custom code." },
  {
    id: "gtm", label: "Tag Manager", how: "Make a Custom HTML tag, paste this, choose the trigger All Pages, and publish. Here the key is part of the address, because Tag Manager can drop the rest.",
    code: (app, key) => `<script src="${app}/messenger.js?key=${key}" async></script>`,
  },
  {
    id: "next", label: "Next.js", how: "Put this in the root layout, inside <body>.",
    code: (app, key) => `import Script from "next/script";\n\n<Script src="${app}/messenger.js" data-key="${key}" strategy="lazyOnload" />`,
  },
];

export function Install({ site }: { site: Site }) {
  const { orgId } = useSupport();
  const app = window.location.origin;
  const here = /^(localhost|127\.|192\.168\.|10\.|\[::1\])/.test(window.location.hostname);
  // Only those who wrote, or are signed in on the website, leave a trace.
  const last = useQuery({
    queryKey: [...supportKeys.sites(orgId), "last", site.id],
    queryFn: async () => {
      const { data, error } = await createClient().from("support_visitors").select("last_seen, about").eq("org_id", orgId).eq("site_id", site.id).order("last_seen", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const page = last.data?.about.page;
  return (
    <Box title="Put it on your website" text="One line of code. It always loads the newest version of the chat, so you never have to change it again.">
      {here && <p data-tone="amber" className="tone-soft rounded-lg px-3 py-2 text-[13px] text-pretty">You have Task Mate open on your own computer, so this code only works here. For your live website, open Task Mate at its live address and copy the code there.</p>}
      <Tabs defaultValue="any">
        <TabsList className="h-auto! max-w-full flex-wrap justify-start">{PLACES.map((p) => <TabsTrigger key={p.id} value={p.id} className="h-7 flex-none">{p.label}</TabsTrigger>)}</TabsList>
        {PLACES.map((p) => (
          <TabsContent key={p.id} value={p.id} className="space-y-2 pt-1">
            <p className="text-[13px] text-pretty text-muted-foreground">{p.how}</p>
            <Code label={`Code for ${p.label}`} text={(p.code ?? ((a, k) => `<script src="${a}/messenger.js" data-key="${k}" async></script>`))(app, site.key)} />
          </TabsContent>
        ))}
      </Tabs>
      {last.isSuccess && (
        <p className="flex items-start gap-1.5 text-[13px] text-muted-foreground">
          {last.data ? <><CircleCheck className="mt-0.5 size-4 shrink-0 text-success" /><span className="min-w-0 break-words">Last used {relativeTime(last.data.last_seen)}{page && <> on {page.replace(/^https?:\/\//, "")}</>}.</span></> : "Nobody has written yet. To check that it works, open your website and send yourself a message."}
        </p>
      )}
      {site.domains.length > 0 && <p className="text-xs text-muted-foreground">It only shows on {site.domains.join(", ")} and their subdomains.</p>}
      <details className="text-[13px]">
        <summary className="cursor-pointer font-medium">Open it from your own buttons and links</summary>
        <div className="mt-3 space-y-3">
          <p className="text-muted-foreground">Any link to <code>#chat</code> opens it, without more code. For other elements:</p>
          <Code
            label="Links and buttons"
            text={`<a href="#chat">Chat with us</a>
<button data-site-chat="open:I'd like a quote">Get a quote</button>
<button data-site-chat="help">Help</button>
<button data-site-chat="article:ID OF AN ARTICLE">How it works</button>`}
          />
          <p className="text-muted-foreground">From JavaScript:</p>
          <Code
            label="Commands"
            text={`// Works even before the chat has loaded.
window.SiteChat = window.SiteChat || function () { (SiteChat.q = SiteChat.q || []).push(arguments) };

SiteChat("open");                       // also "close" and "toggle"
SiteChat("open", "I'd like a quote");   // with a text already in the box
SiteChat("messages");                   // their conversations
SiteChat("help");                       // the help articles
SiteChat("article", "ID OF AN ARTICLE");
SiteChat("hide");                       // take the button away; "show" brings it back
SiteChat("on", "unread", (n) => {});    // also "open" and "close"; "off" stops it`}
          />
        </div>
      </details>
      <details className="text-[13px]">
        <summary className="cursor-pointer font-medium">Move the button, or start without it</summary>
        <div className="mt-3 space-y-3">
          <p className="text-muted-foreground">Add any of these to the script, for example when a cookie notice or a cart is in the way. The numbers are pixels from the edge.</p>
          <Code label="Position" text={`data-bottom="90"   data-offset="24"   data-side="left"   data-hidden`} />
        </div>
      </details>
      <details className="text-[13px]">
        <summary className="cursor-pointer font-medium">It doesn&apos;t show up</summary>
        <div className="mt-3 space-y-3 text-muted-foreground">
          <p>Open the console of your browser on the website. The chat says there why it isn&apos;t showing, in a line that begins with SiteChat.</p>
          <p>If your website has a content security policy, it has to allow this address:</p>
          <Code label="Content security policy" text={`script-src ${app}\nconnect-src ${app}\nframe-src ${app}`} />
        </div>
      </details>
    </Box>
  );
}

const SERVER = `// On your server, for the person who is signed in (Node.js):
import { createHmac } from "node:crypto";

const id = String(user.id);
const email = user.email ?? "";
const hash = createHmac("sha256", process.env.SITE_CHAT_SECRET)
  .update(id + "\\n" + email)
  .digest("hex");`;
const PAGE = `<!-- On the page, before the script of the chat: -->
<script>
  window.SiteChatUser = {
    id: "…", email: "…", hash: "…",       // exactly what you signed
    name: "Ada Lovelace",
    data: { plan: "Pro", orders: 12 }     // shown to your team
  };
</script>

<!-- And when they sign out: -->
<script>SiteChat("logout")</script>`;

/** Tells who is signed in on the website, in a way nobody can fake. */
export function Signing({ site }: { site: Site }) {
  const { orgId } = useSupport();
  const qc = useQueryClient();
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = [...supportKeys.sites(orgId), "secret", site.id];
  const secret = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await createClient().from("support_secrets").select("secret").eq("site_id", site.id).maybeSingle();
      if (error) throw error;
      return data?.secret ?? null;
    },
    enabled: shown,
    gcTime: 0,
  });
  async function renew() {
    setAsking(false);
    setBusy(true);
    const { data, error } = await callSupport("renew_support_secret", { p_site: site.id });
    setBusy(false);
    if (error !== null) return void toast.error(error);
    qc.setQueryData(key, data);
    setShown(true);
    toast.success("There's a new secret");
  }
  async function only(signed_only: boolean) {
    const { error } = await createClient().from("support_sites").update({ signed_only }).eq("id", site.id);
    if (error) return void toast.error("That didn't work. Try again.");
    void qc.invalidateQueries({ queryKey: supportKeys.sites(orgId) });
  }
  return (
    <Box title="People who are signed in on your website" text="If your website has accounts, tell the chat who is there. They keep their conversations on every device, and you know for sure who you're talking to. This takes a developer.">
      <div className="flex flex-wrap items-center gap-2">
        {shown ? (
          secret.isPending ? <p className="text-[13px] text-muted-foreground">Loading…</p> : secret.data ? <div className="w-full"><Code label="The secret" text={secret.data} /></div> : <p className="text-[13px] text-muted-foreground">There&apos;s no secret yet. Make one below.</p>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setShown(true)}><Eye /> Show the secret</Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setAsking(true)}><RefreshCw /> Make a new one</Button>
      </div>
      <p className="text-xs text-muted-foreground">Keep it on your server. Whoever has it can read anyone&apos;s conversations by claiming to be them.</p>
      <details className="text-[13px]">
        <summary className="cursor-pointer font-medium">How to use it</summary>
        <div className="mt-3 space-y-3"><Code label="Code for the server" text={SERVER} /><Code label="Code for the page" text={PAGE} /></div>
      </details>
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-sm font-medium">Only believe signed names</p><p className="text-xs text-pretty text-muted-foreground">Without a signature, a name and address from the page are ignored. Otherwise they show, but as not confirmed.</p></div>
        <Switch aria-label="Only believe signed names" checked={site.signed_only} onCheckedChange={(on) => void only(on)} />
      </div>
      {asking && (
        <Dialog open onOpenChange={() => setAsking(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Make a new secret?</DialogTitle><DialogDescription>The old one stops working right away. If your website uses it, signed-in people can&apos;t open the chat until your server has the new one.</DialogDescription></DialogHeader>
            <DialogFooter><Button variant="outline" onClick={() => setAsking(false)}>Cancel</Button><Button onClick={() => void renew()}>Make a new one</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Box>
  );
}
