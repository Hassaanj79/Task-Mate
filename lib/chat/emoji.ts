import { GROUPS } from "@/lib/chat/emoji-data";

// Loaded when someone first opens the picker or types ":".

export type Emoji = { char: string; name: string; words: string; tones: boolean };

export const EMOJI_GROUPS = GROUPS.map(([title, list]) => ({
  title,
  emoji: list.split("|").map((e): Emoji => {
    const at = e.indexOf(" ");
    const tones = e.startsWith("~");
    const words = e.slice(at + 1);
    return { char: e.slice(tones ? 1 : 0, at), name: words.split(" ", 1)[0], words, tones };
  }),
}));
const ALL = EMOJI_GROUPS.flatMap((g) => g.emoji);
const byChar = new Map(ALL.map((e) => [e.char, e]));
const byName = new Map(ALL.map((e) => [e.name, e]));

export const TONES = ["", "🏻", "🏼", "🏽", "🏾", "🏿"];

/** An emoji in someone's skin tone. */
export function toned(e: Emoji, tone: string) {
  if (!tone || !e.tones) return e.char;
  const [first, ...rest] = [...e.char];
  return first + tone + rest.filter((c, i) => i > 0 || c !== "\uFE0F").join("");
}
/** By its character, or by its name as in :tada: */
export const emojiOf = (char: string) => byChar.get(char);
export const emojiNamed = (name: string) => byName.get(name);

/** Best match first: by name, then by the start of a word, then anywhere. */
export function findEmoji(query: string, limit = 80): Emoji[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (e: Emoji) =>
    e.name === q || e.char === q ? 0
    : e.name.startsWith(q) ? 1
    : ` ${e.words}`.includes(` ${q}`) ? 2
    : e.words.includes(q) ? 3
    : 4;
  return ALL.map((e) => ({ e, r: rank(e) }))
    .filter((x) => x.r < 4)
    .sort((a, b) => a.r - b.r)
    .slice(0, limit)
    .map((x) => x.e);
}
