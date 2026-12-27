// The order of the cards on a company's, contact's or deal's page. Each person
// has their own, kept in a cookie so the page arrives in the right order.

export type RecordKind = "company" | "contact" | "deal";
/** The cards in the left and the right column. */
export type Layout = [left: string[], right: string[]];

const DEFAULT: Record<RecordKind, Layout> = {
  company: [["details", "contacts", "deals", "tasks", "chats", "getrepair", "billing", "usage", "stores", "iris", "other"], ["activity"]],
  contact: [["details", "company", "deals", "tasks", "chats", "other"], ["activity"]],
  deal: [["details", "company", "contact", "tasks", "chats", "other"], ["activity"]],
};

export const layoutCookie = (kind: RecordKind) => `crm_cards_${kind}`;
export const layoutText = (layout: Layout) => layout.map((column) => column.join(".")).join("~");

/** The saved order; cards it doesn't know go where they normally are. */
export function readLayout(kind: RecordKind, text: string): Layout {
  const usual = DEFAULT[kind];
  const left = new Set(usual.flat());
  const saved = text.split("~");
  const layout = [0, 1].map((i) => (saved[i] ?? "").split(".").filter((card) => left.delete(card))) as Layout;
  // Below the card that's normally above it, wherever that is now.
  usual.forEach((column, i) => column.forEach((card, at) => {
    if (!left.has(card)) return;
    const above = column[at - 1];
    const where = above && text ? layout.find((c) => c.includes(above)) : undefined;
    if (where) where.splice(where.indexOf(above) + 1, 0, card);
    else layout[i].push(card);
  }));
  return layout;
}

/** Puts a card before another one, or at the end of a column. */
export function moveCard(layout: Layout, card: string, column: number, before: string | null): Layout {
  if (card === before) return layout;
  const next = layout.map((cards) => cards.filter((c) => c !== card)) as Layout;
  const at = before === null ? -1 : next[column].indexOf(before);
  next[column].splice(at < 0 ? next[column].length : at, 0, card);
  return next;
}
