import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

export type Live = { send: (event: string, payload: Record<string, unknown>) => void; stop: () => void };

/**
 * Listens to one of chat's private topics (migration 0044). `onState` says when
 * the connection is there, also after a break: what happened meanwhile has to
 * be read from the database then.
 */
export function listen(
  topic: string,
  p: {
    on?: Record<string, (payload: Record<string, unknown>) => void>;
    onState?: (joined: boolean) => void;
    /** Shows this person as here, and tells who else is. */
    presence?: { me: string; onChange: (people: string[]) => void };
    /** Open to whoever knows the topic, as with a visitor of a website (migration 0046). */
    open?: boolean;
    client?: ReturnType<typeof createClient>;
  },
): Live {
  const supabase = p.client ?? createClient();
  let channel: RealtimeChannel | null = null;
  let joined = false;
  let stopped = false;

  void (async () => {
    // The last visit's channel may still be closing.
    for (let i = 0; i < 20 && supabase.getChannels().some((c) => c.topic === `realtime:${topic}`); i++)
      await new Promise((r) => setTimeout(r, 100));
    await supabase.realtime.setAuth();
    if (stopped) return;
    const ch = supabase.channel(topic, {
      config: { private: !p.open, broadcast: { self: false }, ...(p.presence && { presence: { key: p.presence.me } }) },
    });
    channel = ch;
    for (const [event, handler] of Object.entries(p.on ?? {}))
      ch.on("broadcast", { event }, ({ payload }) => !stopped && handler(payload ?? {}));
    if (p.presence) {
      const { onChange } = p.presence;
      ch.on("presence", { event: "sync" }, () => !stopped && onChange(Object.keys(ch.presenceState())));
    }
    ch.subscribe((status) => {
      if (stopped) return;
      joined = status === "SUBSCRIBED";
      if (joined && p.presence) void ch.track({});
      p.onState?.(joined);
    });
  })();

  return {
    send: (event, payload) => {
      if (channel && joined) void channel.send({ type: "broadcast", event, payload });
    },
    stop: () => {
      stopped = true;
      if (channel) void supabase.removeChannel(channel);
    },
  };
}
