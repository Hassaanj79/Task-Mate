import { useSyncExternalStore } from "react";

// The emoji someone uses most recently, and their skin tone, in this browser.

const RECENT = "chat-emoji-recent";
const TONE = "chat-emoji-tone";
const FIRST = ["👍", "✅", "❤️", "😂", "🎉", "👀", "🙏", "🔥"];
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
};
const saved = (key: string) => localStorage.getItem(key) ?? "";
function save(key: string, value: string) {
  localStorage.setItem(key, value);
  listeners.forEach((l) => l());
}

export function useRecentEmoji(): string[] {
  const recent = useSyncExternalStore(subscribe, () => saved(RECENT), () => "");
  const own = recent.split(" ").filter(Boolean);
  return [...own, ...FIRST.filter((e) => !own.includes(e))].slice(0, 16);
}
export const useSkinTone = () => useSyncExternalStore(subscribe, () => saved(TONE), () => "");
export const setSkinTone = (tone: string) => save(TONE, tone);

export const usedEmoji = (char: string) =>
  save(RECENT, [char, ...saved(RECENT).split(" ").filter((e) => e && e !== char)].slice(0, 16).join(" "));
