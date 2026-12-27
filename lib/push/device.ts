import { useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import type { News } from "@/lib/push/news";

// Notifications on this device. In a browser they come from public/sw.js, also
// with the app closed. Where that can't be, and in the desktop app, which keeps
// running behind its icon, the open page shows them itself.

type Desktop = {
  isDesktop: true;
  notify: (title: string, body: string, more?: { url?: string; tag?: string }) => Promise<void>;
  /** Newer versions of the desktop app. */
  onOpen?: (open: (url: string) => void) => () => void;
  setBadge?: (count: number) => void;
};
declare global {
  interface Window {
    taskmateDesktop?: Desktop;
  }
}

const OFF = "news-off";
const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

/**
 * on: they show. closed-too: also with the app closed. ask: never asked.
 * iphone: only once it's on the Home Screen.
 */
export type DeviceState = { state: "on" | "off" | "ask" | "blocked" | "unsupported" | "iphone"; closedToo: boolean; desktop: boolean };

const SERVER: DeviceState = { state: "unsupported", closedToo: false, desktop: false };
let subscribed = false;
let now: DeviceState = SERVER;
const listeners = new Set<() => void>();

const canPush = () => !!KEY && "serviceWorker" in navigator && "PushManager" in window;

function look(): DeviceState {
  const desktop = !!window.taskmateDesktop?.isDesktop;
  const off = localStorage.getItem(OFF) === "1";
  if (desktop) return { state: off ? "off" : "on", closedToo: false, desktop };
  const of = (state: DeviceState["state"]) => ({ state, closedToo: state === "on" && subscribed, desktop });
  if (typeof Notification === "undefined")
    return of(/iphone|ipad/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "iphone" : "unsupported");
  if (Notification.permission === "denied") return of("blocked");
  if (Notification.permission === "default") return of(off ? "off" : "ask");
  return of(off ? "off" : "on");
}
function update() {
  const next = look();
  if (JSON.stringify(next) === JSON.stringify(now)) return;
  now = next;
  listeners.forEach((l) => l());
}

export const useDevice = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      update();
      return () => void listeners.delete(l);
    },
    () => now,
    () => SERVER,
  );

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Signs this browser up at its maker's service, and tells the app the address. */
async function subscribe() {
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  const key = bytes(KEY!);
  let sub = await registration.pushManager.getSubscription();
  // Made with other keys: the app can't send to it.
  const old = sub?.options.applicationServerKey;
  if (sub && old && new Uint8Array(old).join() !== key.join()) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  const { error } = await createClient().rpc("save_push_subscription", {
    p_endpoint: endpoint!,
    p_p256dh: keys!.p256dh,
    p_auth: keys!.auth,
    p_agent: navigator.userAgent,
  });
  // Before migration 0045 the open page shows them, as it did.
  return !error;
}

/** On every visit: addresses change, and someone else may have signed in. */
export async function syncDevice() {
  if (look().state === "on" && !window.taskmateDesktop && canPush()) subscribed = await subscribe().catch(() => false);
  update();
}

export async function turnOn(): Promise<DeviceState> {
  localStorage.removeItem(OFF);
  if (!window.taskmateDesktop && typeof Notification !== "undefined" && Notification.permission === "default")
    await Notification.requestPermission().catch(() => {});
  await syncDevice();
  return now;
}

export async function turnOff() {
  localStorage.setItem(OFF, "1");
  subscribed = false;
  update();
  if (!("serviceWorker" in navigator)) return;
  const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager?.getSubscription();
  if (!sub) return;
  await createClient().rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => {});
}

/**
 * Shows news from the open page, where the browser doesn't get it pushed. Not
 * while someone is looking: then it's on screen.
 */
export function showHere(news: News, open: (url: string) => void) {
  const { state, closedToo, desktop } = look();
  if (state !== "on" || closedToo || document.hasFocus()) return;
  if (desktop) return void window.taskmateDesktop!.notify(news.title, news.body, { url: news.url, tag: news.tag });
  try {
    // The tag keeps several open windows from each showing one.
    const n = new Notification(news.title, { body: news.body, tag: news.tag, icon: "/brand/icon-512.png" });
    n.onclick = () => {
      window.focus();
      open(news.url);
      n.close();
    };
  } catch {
    // Not possible in this browser without being pushed.
  }
}

/** An example, however this device shows them. */
export async function showExample() {
  const title = "It works";
  const body = "This is how you'll hear from your team.";
  if (window.taskmateDesktop) return window.taskmateDesktop.notify(title, body);
  if (subscribed) return (await navigator.serviceWorker.ready).showNotification(title, { body, icon: "/brand/icon-512.png" });
  new Notification(title, { body, icon: "/brand/icon-512.png" });
}
