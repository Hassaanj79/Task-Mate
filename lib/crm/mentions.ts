// Tagging someone in a note is plain text: "@" and their name.

type Person = { id: string; name: string };
/** `ids` is set on the parts that tag someone. */
export type Part = { text: string; ids?: string[] };

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function splitMentions(text: string, people: Person[]): Part[] {
  if (!text.includes("@") || people.length === 0) return [{ text }];
  // Longest first, so that "@Ann Lee" isn't taken for Ann.
  const names = [...new Set(people.map((p) => p.name.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (names.length === 0) return [{ text }];
  // Not inside an email address or a longer name.
  const tag = new RegExp(`(^|[^\\p{L}\\p{N}._-])(@(?:${names.map(literal).join("|")}))(?![\\p{L}\\p{N}])`, "giu");
  const parts: Part[] = [];
  let done = 0;
  for (const m of text.matchAll(tag)) {
    const from = m.index + m[1].length;
    if (from > done) parts.push({ text: text.slice(done, from) });
    const name = m[2].slice(1).toLowerCase();
    parts.push({ text: m[2], ids: people.filter((p) => p.name.trim().toLowerCase() === name).map((p) => p.id) });
    done = from + m[2].length;
  }
  if (done < text.length) parts.push({ text: text.slice(done) });
  return parts;
}

export const mentionedIn = (text: string | null | undefined, people: Person[]) => [
  ...new Set(splitMentions(text ?? "", people).flatMap((p) => p.ids ?? [])),
];
