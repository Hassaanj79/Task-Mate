"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Waiting } from "@/components/chat/conversation";
import { NotReady } from "@/components/crm/not-ready";
import { Articles } from "@/components/support/articles";
import { Inbox, VIEWS } from "@/components/support/inbox";
import { Macros } from "@/components/support/macros";
import { Mentions } from "@/components/support/mentions";
import { SupportReports } from "@/components/support/reports";
import { SupportTasks } from "@/components/support/tasks";
import { Workflows } from "@/components/support/workflows";
import { useSupport } from "@/components/support/support-context";

const ArticleEditor = dynamic(() => import("@/components/support/article-editor").then((m) => m.ArticleEditor), { loading: () => <Waiting /> });

/** All of support but its settings. It follows the address itself, as chat does. */
export function SupportScreen() {
  const { setUp, loading, base } = useSupport();
  const path = usePathname();
  if (!setUp) return <div className="p-3 md:p-5"><NotReady what="Support" migration="0046" /></div>;
  if (loading) return <Waiting />;
  const [place = "", id] = path.slice(base.length + 1).split("/");
  if (place === "articles") return id ? <ArticleEditor key={id} id={id} /> : <Articles />;
  // Their address when they were saved replies.
  if (place === "macros" || place === "replies") return <Macros />;
  if (place === "reports") return <SupportReports />;
  if (place === "mentions") return <Mentions />;
  if (place === "tasks") return <SupportTasks />;
  if (place === "workflows") return <Workflows />;
  const view = place in VIEWS ? (place as keyof typeof VIEWS) : "open";
  return <Inbox key={view} view={view} />;
}
