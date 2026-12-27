"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { displayName } from "@/lib/format";
import { showHere, syncDevice, turnOn, useDevice } from "@/lib/push/device";
import { kindOf, newsOf } from "@/lib/push/news";
import { fetchNotifications } from "@/lib/queries";
import { createClient } from "@/lib/supabase/client";

const ASKED = "news-asked";
const ASK_AGAIN = 30 * 24 * 60 * 60_000;

// News while the app is open: a message at the edge of the screen, the bell,
// and a notification of the device where it isn't pushed there (lib/push).
export function NotificationsListener() {
  const { activeOrg, activeSlug, currentUserId, profile } = useShell();
  const queryClient = useQueryClient();
  const router = useRouter();
  const device = useDevice();
  const latest = useRef({ router, off: profile?.push_off });
  useEffect(() => {
    latest.current = { router, off: profile?.push_off };
  });

  // This browser's address at its maker's service, and clicks on what it shows.
  useEffect(() => {
    void syncDevice();
    const open = (url: string) => latest.current.router.push(url);
    const stop = window.taskmateDesktop?.onOpen?.(open);
    if (!("serviceWorker" in navigator)) return stop;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "open" && typeof e.data.url === "string" && /^\/(?!\/)/.test(e.data.url)) open(e.data.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => {
      stop?.();
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, [currentUserId]);

  // Browsers want a click before they ask, and people want to know what for.
  useEffect(() => {
    if (device.state !== "ask" || Date.now() - Number(localStorage.getItem(ASKED) ?? 0) < ASK_AGAIN) return;
    const timer = setTimeout(() => {
      localStorage.setItem(ASKED, String(Date.now()));
      toast("Hear from your team when the app is closed", {
        id: "news-ask",
        description: "Messages, mentions and tasks can show up on this device.",
        duration: 20_000,
        action: { label: "Turn on", onClick: () => void turnOn() },
        cancel: { label: "Not now", onClick: () => {} },
      });
    }, 8_000);
    return () => clearTimeout(timer);
  }, [device.state]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`notif-${currentUserId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${currentUserId}` },
        async (payload) => {
          const row = payload.new as { id: string; org_id: string; chat_message_id?: string | null };
          void queryClient.invalidateQueries({ queryKey: ["notifications", activeOrg.id] });
          // Chat announces its messages itself, and other workspaces have their own bell.
          if (row.chat_message_id || row.org_id !== activeOrg.id) return;
          // The change itself doesn't say who did it, or to what.
          const all = await fetchNotifications(activeOrg.id).catch(() => []);
          const n = all.find((x) => x.id === row.id);
          if (!n) return;
          const news = newsOf(activeSlug, { id: n.id, type: n.type, actor: n.actor && displayName(n.actor), body: n.body, about: n });
          // Not for the conversation that's on screen.
          if (n.support && document.hasFocus() && new URLSearchParams(window.location.search).get("c") === n.support.id) return;
          const open = () => latest.current.router.push(news.url);
          toast(news.title, { id: n.id, description: news.body, action: { label: "Open", onClick: open } });
          if (!latest.current.off?.includes(kindOf(n.type))) showHere(news, open);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, activeOrg.id, activeSlug, queryClient]);

  return null;
}
