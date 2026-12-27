import type { SuggestionProps, SuggestionKeyDownProps } from "@tiptap/suggestion";

/** The menu that opens at the cursor after "@" or "/", without a library. */
export function suggestionMenu<T>(show: (item: T) => { label: string; hint?: string }) {
  let el: HTMLDivElement | null = null;
  let items: T[] = [];
  let selected = 0;
  let command: ((item: T) => void) | null = null;
  let rect: DOMRect | null = null;

  function paint() {
    if (!el) return;
    el.replaceChildren();
    el.style.display = items.length === 0 ? "none" : "block";
    items.forEach((item, i) => {
      const { label, hint } = show(item);
      const b = document.createElement("button");
      b.type = "button";
      b.style.cssText = `display:flex;align-items:baseline;justify-content:space-between;gap:16px;width:100%;text-align:left;padding:6px 10px;border-radius:6px;font-size:13px;cursor:pointer;color:var(--foreground);background:${i === selected ? "var(--accent)" : "transparent"};`;
      b.append(label);
      if (hint) {
        const h = document.createElement("span");
        h.textContent = hint;
        h.style.cssText = "font-size:11px;color:var(--muted-foreground);";
        b.append(h);
      }
      b.onmousedown = (e) => {
        e.preventDefault();
        command?.(item);
      };
      b.onmousemove = () => {
        if (selected === i) return;
        selected = i;
        paint();
      };
      el!.append(b);
      if (i === selected) b.scrollIntoView({ block: "nearest" });
    });
    if (!rect) return;
    // Above the line when there's no room under it.
    const { offsetWidth: w, offsetHeight: h } = el;
    const below = rect.bottom + 6 + h <= window.innerHeight || rect.top - 6 - h < 0;
    el.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - w - 8))}px`;
    el.style.top = `${below ? rect.bottom + 6 : rect.top - 6 - h}px`;
  }

  function update(props: SuggestionProps<T>) {
    items = props.items;
    command = props.command;
    rect = props.clientRect?.() ?? rect;
    selected = Math.min(selected, Math.max(items.length - 1, 0));
    paint();
  }
  function close() {
    el?.remove();
    el = null;
  }

  return {
    onStart(props: SuggestionProps<T>) {
      close();
      selected = 0;
      el = document.createElement("div");
      el.dataset.mentionPopup = "";
      el.style.cssText =
        "position:fixed;z-index:300;pointer-events:auto;min-width:200px;max-height:300px;overflow-y:auto;padding:4px;background:var(--popover);border:1px solid var(--border);border-radius:10px;box-shadow:0 12px 34px rgba(0,0,0,.18);";
      document.body.append(el);
      update(props);
    },
    onUpdate: update,
    onKeyDown({ event }: SuggestionKeyDownProps) {
      if (!el || items.length === 0) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        selected = (selected + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        paint();
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        command?.(items[selected]);
        return true;
      }
      if (event.key === "Escape") {
        close();
        return true;
      }
      return false;
    },
    onExit: close,
  };
}
