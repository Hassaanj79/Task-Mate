"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { MembershipOrg } from "@/lib/auth";
import type { AccessModule, OrgRole, Profile, Project } from "@/lib/database.types";
import { levelOf, roleIn } from "@/lib/rbac";

export type ShellData = {
  profile: Profile | null;
  currentUserId: string;
  orgs: MembershipOrg[];
  activeSlug: string;
  activeOrg: MembershipOrg;
  projects: Pick<Project, "id" | "name" | "color" | "icon" | "parent_id">[];
  /** In the workspace as a whole. Within a module: useRole. */
  role: OrgRole;
  counts: { myTasks: number; inbox: number };
};

type ShellContextValue = ShellData & {
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** Where a module puts its own buttons in the top bar. */
  actionsSlot: HTMLElement | null;
  setActionsSlot: (el: HTMLElement | null) => void;
};

const Ctx = createContext<ShellContextValue | null>(null);

export function useShell() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useShell must be used within ShellProvider");
  return v;
}

/** The person's role within one module: who may only view it is a viewer there. */
export const useRole = (module: AccessModule): OrgRole => roleIn(useShell().activeOrg, module);

/** 0 nothing, 1 view, 2 edit. */
export const useLevel = (module: AccessModule) => levelOf(useShell().activeOrg, module);

export function ShellProvider({
  data,
  children,
}: {
  data: ShellData;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem("tm-sidebar-collapsed") === "1");
  }, []);

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      localStorage.setItem("tm-sidebar-collapsed", next ? "1" : "0");
      return next;
    });
  }

  return (
    <Ctx.Provider
      value={{
        ...data,
        mobileOpen,
        setMobileOpen,
        searchOpen,
        setSearchOpen,
        collapsed,
        toggleCollapsed,
        actionsSlot,
        setActionsSlot,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
