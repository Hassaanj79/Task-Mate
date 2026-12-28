// The order of the cards on a company's, contact's or deal's page. Each person
// has their own, kept in a cookie so the page arrives in the right order.

export type RecordKind = "company" | "contact" | "deal";
/** The cards in the left, middle and right column. */
export type Layout = [left: string[], middle: string[], right: string[]];

const DEFAULT: Record<RecordKind, Layout> = {
  company: [["details", "billing", "usage", "stores", "iris", "other"], ["activity"], ["contacts", "deals", "tasks", "chats"]],
  contact: [["details", "other"], ["activity"], ["company", "deals", "tasks", "chats"]],
  deal: [["details", "other"], ["activity"], ["products", "company", "contact", "tasks", "chats"]],
};

export const layoutCookie = (kind: RecordKind) => `crm_cards_${kind}`;
export const layoutText = (layout: Layout) => layout.map((column) => column.join(".")).join("~");

const SECTION = "f_";
/** The card of a section of fields, by a name that fits in the cookie. */
export function sectionCard(section: string): string {
  let n = 5381;
  for (const c of section.trim().toLowerCase()) n = (Math.imul(n, 33) ^ c.codePointAt(0)!) >>> 0;
  return SECTION + n.toString(36);
}

/** The saved order; cards it doesn't say anything about go where they normally are, sections of fields at the top right. */
export function readLayout(kind: RecordKind, text: string, sections: string[] = []): Layout {
  const usual = DEFAULT[kind].map((column, i) => (i === 2 ? [...sections, ...column] : column));
  const left = new Set(usual.flat());
  const saved = text.split("~");
  // From when there were two columns.
  if (saved.length !== 3) return usual as Layout;
  const seen = new Set<string>();
  const layout = saved.map((column) =>
    column.split(".").filter((card) => {
      // A section this record doesn't show keeps its place for those that do.
      if (seen.has(card) || !(left.delete(card) || card.startsWith(SECTION))) return false;
      seen.add(card);
      return true;
    }),
  ) as Layout;
  // Below the card that's normally above it, wherever that is now.
  usual.forEach((column, i) => column.forEach((card, at) => {
    if (!left.has(card)) return;
    const where = at > 0 ? layout.find((c) => c.includes(column[at - 1])) : undefined;
    if (where) where.splice(where.indexOf(column[at - 1]) + 1, 0, card);
    else layout[i].unshift(card);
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
