import { createClient } from "@/lib/supabase/client";

// Tells the database who is there (new conversations go to them), and which
// conversation is in front of them (for the handling time).

let queue: Promise<unknown> = Promise.resolve();
let missing = false;
/** One after the other, so leaving one conversation can't overtake opening the next. */
function say(orgId: string, working: boolean, conversation: string | null) {
  queue = queue.then(async () => {
    if (missing) return;
    const { error } = await createClient().rpc("support_here", { p_org: orgId, p_working: working, p_conversation: conversation });
    // Before migration 0049.
    if (error?.code === "PGRST202") missing = true;
  }).catch(() => {});
}

export function stayOnline(orgId: string) {
  const beat = () => say(orgId, false, null);
  beat();
  const timer = setInterval(beat, 60_000);
  window.addEventListener("focus", beat);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", beat);
  };
}

const IDLE = 60_000;
const SIGNS = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
/** Counts while the page is in front and something is done on it now and then. */
export function workOn(orgId: string, conversation: string) {
  let last = Date.now();
  let on = false;
  const look = () => {
    const now = document.visibilityState === "visible" && document.hasFocus() && Date.now() - last < IDLE;
    if (now || on) say(orgId, true, now ? conversation : null);
    on = now;
  };
  const sign = () => {
    last = Date.now();
    if (!on) look();
  };
  look();
  const timer = setInterval(look, 20_000);
  for (const s of SIGNS) window.addEventListener(s, sign, { passive: true });
  window.addEventListener("focus", sign);
  window.addEventListener("blur", look);
  document.addEventListener("visibilitychange", look);
  return () => {
    clearInterval(timer);
    for (const s of SIGNS) window.removeEventListener(s, sign);
    window.removeEventListener("focus", sign);
    window.removeEventListener("blur", look);
    document.removeEventListener("visibilitychange", look);
    if (on) say(orgId, true, null);
  };
}
