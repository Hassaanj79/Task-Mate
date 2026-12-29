import type { JSONContent } from "@tiptap/core";
import { yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as Y from "yjs";
import { createClient } from "@/lib/supabase/client";

// Keeps an open document the same for everyone in it.
//
// The database has the truth: every change is a numbered row in doc_updates,
// with no gaps. A change goes there first and is then announced to the others on
// the live channel. Whoever misses an announcement sees the gap in the numbers
// and reads the rows it lacks, so losing the live connection only makes changes
// slower to arrive.

export type SyncState = "loading" | "saved" | "saving" | "offline" | "stopped";
export type SyncStatus = { state: SyncState; problem: string | null };
export type Viewer = { user: string; client: number };

const SAVE_AFTER = 400;
/** Larger changes are only announced; the others read them from the database. */
const MAX_LIVE = 100_000;

export function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function plainText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "mention") return `@${node.attrs?.label ?? ""}`;
  return (node.content ?? []).map(plainText).join(node.type === "paragraph" || node.type === "heading" ? "" : " ");
}

/** The start of the text, for lists. */
export const excerptOf = (content: JSONContent) => plainText(content).replace(/\s+/g, " ").trim().slice(0, 300);

export class DocSync {
  readonly ydoc = new Y.Doc();
  readonly awareness = new Awareness(this.ydoc);
  readonly text = this.ydoc.getXmlFragment("default");
  status: SyncStatus = { state: "loading", problem: null };
  viewers: Viewer[] = [];

  private supabase = createClient();
  private channel: RealtimeChannel | null = null;
  private joined = false;
  private closed = false;
  /** The last change this browser has, with all before it. */
  private seq = 0;
  private unsent: Uint8Array[] = [];
  /** The saved text is behind the changes, because others saved too. */
  private stale = false;
  private pushing = false;
  private pulling: Promise<void> | null = null;
  private pullAgain = false;
  private failures = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private caretTimer: ReturnType<typeof setTimeout> | undefined;
  private poll: ReturnType<typeof setInterval> | undefined;
  private lastPull = 0;
  private listeners = new Set<() => void>();

  constructor(
    readonly docId: string,
    private userId: string,
    private canEdit: boolean,
    /** Someone changed the title, the pages or who has access. */
    private onDetails: () => void,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getStatus = () => this.status;
  getViewers = () => this.viewers;

  private set(state: SyncState, problem: string | null = null) {
    if (this.status.state === state && this.status.problem === problem) return;
    this.status = { state, problem };
    this.listeners.forEach((l) => l());
  }

  /** There is something the database doesn't have yet. */
  get dirty() {
    return this.unsent.length > 0 || this.pushing || this.stale;
  }

  async start() {
    this.ydoc.on("update", this.onChange);
    this.awareness.on("update", this.onCaret);
    window.addEventListener("beforeunload", this.onUnload);
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    this.poll = setInterval(() => {
      if (document.hidden) return;
      if (this.status.state === "loading" || Date.now() - this.lastPull > (this.joined ? 60_000 : 10_000))
        void this.pull();
    }, 5_000);
    await this.pull(true);
    await this.join();
  }

  /** Stops listening. What isn't saved yet still goes out. */
  stop() {
    this.closed = true;
    clearInterval(this.poll);
    clearTimeout(this.caretTimer);
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    if (this.canEdit && this.joined)
      this.send("caret", { data: toBase64(encodeAwarenessUpdate(this.leave(), [this.ydoc.clientID])) });
    this.awareness.off("update", this.onCaret);
    this.awareness.destroy();
    this.ydoc.off("update", this.onChange);
    this.listeners.clear();
    void this.finish();
  }

  private leave() {
    this.awareness.off("update", this.onCaret);
    this.awareness.setLocalState(null);
    return this.awareness;
  }

  private async finish() {
    clearTimeout(this.saveTimer);
    for (let i = 0; i < 5 && this.dirty && this.status.state !== "stopped"; i++) {
      if (this.pushing) await new Promise((r) => setTimeout(r, 300));
      else await this.push();
    }
    window.removeEventListener("beforeunload", this.onUnload);
    if (this.channel) void this.supabase.removeChannel(this.channel);
    this.channel = null;
  }

  private onUnload = (e: BeforeUnloadEvent) => {
    if (this.dirty && this.status.state !== "stopped") e.preventDefault();
  };
  private wake = () => {
    if (document.hidden) return;
    void this.pull();
    if (this.dirty) void this.push();
  };

  // -- What this person writes ------------------------------------------------

  private onChange = (update: Uint8Array, origin: unknown) => {
    if (origin === this || !this.canEdit || this.status.state === "stopped") return;
    this.unsent.push(update);
    if (this.status.state !== "offline") this.set("saving");
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.push(), SAVE_AFTER);
  };

  private json(): JSONContent {
    const doc = yXmlFragmentToProsemirrorJSON(this.text) as JSONContent;
    return doc.content?.length ? doc : { type: "doc", content: [{ type: "paragraph" }] };
  }

  private async push(): Promise<void> {
    if (this.pushing || (this.unsent.length === 0 && !this.stale)) return;
    this.pushing = true;
    const update = this.unsent.length ? Y.mergeUpdates(this.unsent) : null;
    this.unsent = [];
    this.stale = false;
    const content = this.json();
    const { data, error } = await this.supabase.rpc("push_doc", {
      p_doc: this.docId,
      p_base: this.seq,
      p_data: update && toBase64(update),
      p_content: content,
      p_excerpt: excerptOf(content),
    });
    this.pushing = false;

    if (error) {
      // Kept. Sending a change twice does no harm.
      if (update) this.unsent.unshift(update);
      else this.stale = true;
      if (error.code === "42501" || error.code === "P0001")
        return this.set("stopped", error.code === "P0001" ? error.message : "You can no longer edit this document.");
      if (error.code === "23514") return this.set("offline", "This page is too long to save. Move part of it to a new page.");
      this.set("offline");
      if (this.closed) return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => void this.push(), Math.min(30_000, 1_000 * 2 ** this.failures++));
      return;
    }

    this.failures = 0;
    const { seq, current } = data[0];
    if (update) {
      const live = toBase64(update);
      this.send("change", live.length > MAX_LIVE ? { seq } : { seq, data: live });
    }
    if (current) this.seq = Math.max(this.seq, seq);
    else {
      // Others saved in between: read theirs, then save the text of it all.
      this.stale = true;
      const before = this.seq;
      await this.pull();
      if (this.seq === before) {
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => void this.push(), 3_000);
        return;
      }
    }
    if (this.unsent.length > 0 || this.stale) return this.push();
    this.set("saved");
  }

  // -- What others write ------------------------------------------------------

  /** Reads the changes this browser doesn't have. */
  private pull(first = false): Promise<void> {
    if (this.pulling) {
      this.pullAgain = true;
      return this.pulling;
    }
    this.pulling = this.read(first).finally(() => {
      this.pulling = null;
    });
    return this.pulling;
  }

  private async read(first: boolean) {
    let rows = 0;
    do {
      this.pullAgain = false;
      for (let more = true; more; ) {
        const { data, error } = await this.supabase
          .from("doc_updates")
          .select("seq, data")
          .eq("doc_id", this.docId)
          .gt("seq", this.seq)
          .order("seq")
          .limit(200);
        this.lastPull = Date.now();
        if (error) {
          if (this.status.state !== "loading" && this.status.state !== "stopped") this.set("offline");
          else if (this.status.state === "loading") this.set("loading", "Can't reach the server. Trying again…");
          return;
        }
        if (data.length > 0) {
          Y.transact(this.ydoc, () => data.forEach((r) => Y.applyUpdate(this.ydoc, fromBase64(r.data), this)), this);
          this.seq = Math.max(this.seq, data[data.length - 1].seq);
        }
        rows += data.length;
        more = data.length === 200;
      }
    } while (this.pullAgain);
    if (this.status.state === "loading" || (this.status.state === "offline" && !this.dirty)) this.set("saved");
    // Many small changes make a document slow to open: swap them for one.
    if (first && rows > 100 && this.canEdit && !this.dirty)
      void this.supabase
        .rpc("compact_doc", {
          p_doc: this.docId,
          p_seq: this.seq,
          p_data: toBase64(Y.encodeStateAsUpdate(this.ydoc)),
        })
        .then(() => {});
  }

  private async join() {
    const topic = `doc:${this.docId}`;
    // The last visit's channel may still be closing.
    for (let i = 0; i < 20 && this.supabase.getChannels().some((c) => c.topic === `realtime:${topic}`); i++)
      await new Promise((r) => setTimeout(r, 150));
    await this.supabase.realtime.setAuth();
    if (this.closed) return;
    const me: Viewer = { user: this.userId, client: this.ydoc.clientID };
    const channel = this.supabase.channel(topic, {
      config: { private: true, broadcast: { self: false }, presence: { key: String(me.client) } },
    });
    this.channel = channel;
    channel
      .on("broadcast", { event: "change" }, ({ payload }) => {
        if (this.closed || typeof payload?.seq !== "number" || payload.seq <= this.seq) return;
        if (payload.seq === this.seq + 1 && typeof payload.data === "string" && !this.pulling) {
          try {
            Y.applyUpdate(this.ydoc, fromBase64(payload.data), this);
            this.seq = payload.seq;
          } catch {
            void this.pull();
          }
        } else void this.pull();
      })
      .on("broadcast", { event: "caret" }, ({ payload }) => {
        if (this.closed || typeof payload?.data !== "string") return;
        try {
          applyAwarenessUpdate(this.awareness, fromBase64(payload.data), this);
        } catch {
          // Someone else's cursor isn't worth an error.
        }
      })
      .on("broadcast", { event: "details" }, () => !this.closed && this.onDetails())
      .on("presence", { event: "sync" }, () => {
        if (this.closed) return;
        this.viewers = Object.values(channel.presenceState<Viewer>())
          .flat()
          .map(({ user, client }) => ({ user, client }))
          .filter((v) => v.client !== me.client);
        this.listeners.forEach((l) => l());
      })
      // Newcomers don't know where the cursors are.
      .on("presence", { event: "join" }, () => this.sendCaret())
      .on("presence", { event: "leave" }, ({ leftPresences }) => {
        if (!this.closed)
          removeAwarenessStates(this.awareness, leftPresences.map((p) => (p as unknown as Viewer).client), this);
      })
      .subscribe((status) => {
        this.joined = status === "SUBSCRIBED";
        if (!this.joined || this.closed) return;
        void channel.track(me);
        // For what was announced before this browser was listening.
        void this.pull();
      });
  }

  private onCaret = (_: unknown, origin: unknown) => {
    if (origin !== this) this.sendCaret();
  };
  private sendCaret() {
    if (!this.canEdit || !this.joined || this.closed || this.caretTimer) return;
    this.caretTimer = setTimeout(() => {
      this.caretTimer = undefined;
      if (this.awareness.getLocalState())
        this.send("caret", { data: toBase64(encodeAwarenessUpdate(this.awareness, [this.ydoc.clientID])) });
    }, 120);
  }

  /** Tells the others the title, the pages or the access changed. */
  announceDetails() {
    this.send("details", {});
  }

  private send(event: string, payload: Record<string, unknown>) {
    if (this.channel && this.joined) void this.channel.send({ type: "broadcast", event, payload });
  }
}
