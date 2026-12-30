"use client";

import {
  Archive,
  BarChart3,
  AlarmClock,
  AtSign,
  BookOpen,
  Building2,
  CircleCheck,
  CheckSquare,
  CircleDollarSign,
  ClipboardList,
  Contact,
  FileText,
  FolderKanban,
  Gauge,
  History,
  Home,
  Inbox,
  LayoutDashboard,
  LayoutTemplate,
  IterationCw,
  ListChecks,
  Bell,
  Globe,
  Headset,
  MessageSquareText,
  MessagesSquare,
  Package,
  Palette,
  Plug,
  Settings,
  SlidersHorizontal,
  Split,
  Tag,
  Target,
  TextCursorInput,
  Trophy,
  Upload,
  User,
  UserRoundX,
  UserPlus,
  Users,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useShell } from "@/components/app/shell-context";
import { screenTone, type Tone } from "@/lib/crm/tones";
import { useChatCount } from "@/components/chat/chat-context";
import { useSupport } from "@/components/support/support-context";
import { placeOf, type Module } from "@/lib/navigating";
import { projectTree } from "@/lib/project-tree";
import { canManageMembers, canSee, canWrite, roleIn } from "@/lib/rbac";

// The parts of the app, along the top, and the screens of each, in the left panel.

export type MenuItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  count?: number;
  /** The colour of the screen; a module has none. */
  tone?: Tone;
  /** Active only on its own page, not on those below it. */
  exact?: boolean;
};
export type MenuProject = { id: string; name: string; color: string | null; icon: string | null; depth: number };
export type MenuSection = { title?: string; items?: MenuItem[]; projects?: MenuProject[] };

export const MODULE_TITLE: Record<Module, string> = {
  crm: "CRM",
  tasks: "Tasks",
  chat: "Chat",
  support: "Support",
  design: "Design",
  settings: "Settings",
};

/** The modules this person has. */
export function useModules(): (MenuItem & { module: Module })[] {
  const { activeOrg, activeSlug, counts } = useShell();
  const chat = useChatCount();
  const support = useSupport();
  const base = `/${activeSlug}`;
  return [
    ...(canSee(activeOrg, "crm") ? [{ module: "crm" as const, label: "CRM", href: `${base}/crm`, icon: Contact }] : []),
    canSee(activeOrg, "tasks")
      ? { module: "tasks", label: "Tasks", href: base, icon: CheckSquare, count: counts.inbox }
      : // Notifications come from every module.
        { module: "tasks", label: "Inbox", href: `${base}/inbox`, icon: Inbox, count: counts.inbox },
    ...(canSee(activeOrg, "chat") ? [{ module: "chat" as const, label: "Chat", href: `${base}/chat`, icon: MessagesSquare, count: chat }] : []),
    ...(canSee(activeOrg, "support") ? [{ module: "support" as const, label: "Support", href: `${base}/support`, icon: Headset, count: Math.min(support.counts?.waiting ?? 0, 99) }] : []),
    ...(canSee(activeOrg, "design") ? [{ module: "design" as const, label: "Design", href: `${base}/design`, icon: Palette }] : []),
  ];
}

/** What the left panel lists for a module. */
export function useModuleMenu(module: Module): MenuSection[] {
  const { activeOrg, activeSlug, role, counts, projects } = useShell();
  const { counts: support, mentions } = useSupport();
  const base = `/${activeSlug}`;
  const admin = canManageMembers(role);
  const item = (label: string, path: string, icon: LucideIcon, more?: Partial<MenuItem>): MenuItem => ({
    label,
    href: `${base}${path}`,
    icon,
    tone: screenTone(`${base}${path}`),
    ...more,
  });

  const crm = (label: string, area: string, icon: LucideIcon, more?: Partial<MenuItem>) =>
    item(label, area ? `/crm/${area}` : "/crm", icon, more);
  if (module === "crm")
    return [
      {
        items: [
          crm("Home", "", Home, { exact: true }),
          crm("Leads", "leads", UserPlus),
          crm("Contacts", "contacts", Users),
          crm("Companies", "companies", Building2),
          crm("Deals", "deals", CircleDollarSign),
          crm("Activities", "activities", ListChecks),
          crm("Dashboards", "dashboards", LayoutDashboard),
          crm("Reports", "reports", BarChart3),
          crm("Performance", "performance", Trophy),
          crm("Change log", "changes", History),
        ],
      },
    ];

  // Chat has a panel of its own: ChatNav.
  if (module === "chat") return [];

  if (module === "support")
    return [
      {
        title: "Conversations",
        items: [
          item("Open", "/support", Inbox, { exact: true, count: support?.open }),
          item("Yours", "/support/mine", User, { count: support?.mine }),
          item("Team inbox", "/support/unassigned", UserRoundX, { count: support?.unassigned }),
          item("Snoozed", "/support/snoozed", AlarmClock, { count: support?.snoozed }),
          item("Closed", "/support/closed", CircleCheck),
          item("Mentions and reactions", "/support/mentions", AtSign, { count: Math.min(mentions, 99) }),
          item("Tasks", "/support/tasks", CheckSquare),
        ],
      },
      {
        title: "Answers",
        items: [
          item("Help articles", "/support/articles", BookOpen),
          item("Macros", "/support/macros", MessageSquareText),
          item("Report", "/support/reports", BarChart3),
        ],
      },
      ...(admin ? [{ title: "Setup", items: [item("Workflows", "/support/workflows", Zap), item("Websites", "/settings/support", Globe)] }] : []),
    ];

  if (module === "design")
    return [
      {
        items: [
          item("Designs", "/design", LayoutTemplate, { exact: true }),
          item("Brand", "/design/brand", Palette),
        ],
      },
    ];

  if (module === "settings")
    return [
      {
        title: "Workspace",
        items: [
          item("My profile", "/settings/profile", User),
          item("Notifications", "/settings/notifications", Bell),
          item("Workspace settings", "/settings/general", Settings),
          ...(admin
            ? [
                item("Members", "/settings/members", Users),
              ]
            : []),
          ...(canSee(activeOrg, "api") ? [item("Integrations", "/settings/integrations", Plug)] : []),
        ],
      },
      ...(admin ? [{ title: "CRM", items: [item("Fields", "/settings/crm/fields", TextCursorInput), item("Pipelines", "/settings/crm", CircleDollarSign, { exact: true }), item("Products", "/settings/crm/products", Package), item("Home page", "/settings/crm/home", Home), item("Lead routing", "/settings/crm/routing", Split), item("Workflows", "/settings/crm/workflows", Workflow)] }] : []),
      ...(canSee(activeOrg, "tasks") ? [{
        title: "Tasks",
        items: [
          item("Types", "/settings/labels", Tag),
          item("Fields", "/settings/fields", SlidersHorizontal),
          ...(admin
            ? [
                item("Automations", "/settings/automations", Zap),
                item("Import tasks", "/settings/import", Upload),
              ]
            : []),
        ],
      }] : []),
      ...(canSee(activeOrg, "chat") ? [{ title: "Chat", items: [item("Chat settings", "/settings/chat", MessagesSquare)] }] : []),
      ...(admin ? [{ title: "Support", items: [item("Websites", "/settings/support", Globe)] }] : []),
    ];

  if (!canSee(activeOrg, "tasks")) return [{ items: [item("Inbox", "/inbox", Inbox, { count: counts.inbox })] }];

  const tree = projectTree(projects);
  const below = (parent: string | null, depth: number): MenuProject[] =>
    (tree.get(parent) ?? []).flatMap((p) => [{ ...p, depth }, ...below(p.id, depth + 1)]);
  return [
    {
      items: [
        item("Home", "", Home, { exact: true }),
        item("My tasks", "/my-tasks", CheckSquare, { count: counts.myTasks }),
        item("Inbox", "/inbox", Inbox, { count: counts.inbox }),
        item("Goals", "/goals", Target),
        item("Sprints", "/sprints", IterationCw),
        item("Workload", "/workload", Gauge),
        item("Reports", "/reports", BarChart3),
        item("All projects", "/projects", FolderKanban, { exact: true }),
        item("Docs", "/docs", FileText),
        item("Forms", "/forms", ClipboardList),
        item("Archive", "/archive", Archive),
      ],
    },
    // Empty, it still has the button that adds the first one.
    ...(projects.length > 0 || canWrite(roleIn(activeOrg, "tasks")) ? [{ title: "Projects", projects: below(null, 0) }] : []),
  ];
}

/** The screen of the menu an address is on or under: its name, icon and colour. */
export function useMenuItem(path: string): MenuItem | undefined {
  return useModuleMenu(placeOf(path).module)
    .flatMap((s) => s.items ?? [])
    .filter((i) => path === i.href || (!i.exact && path.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
