// A design refers to a logo of the brand by name, as in src="logo:Main". That
// way it keeps working, and follows the brand when the logo changes.
const LOGO = /(["'(])logo:([^"')]{1,100})(?=["')])/g;

const key = (name: string) => name.trim().toLowerCase();
function nameIn(text: string) {
  try {
    return key(decodeURIComponent(text));
  } catch {
    return key(text);
  }
}

/** The logos a design uses, in lower case. */
export const logosIn = (html: string) => [...new Set([...html.matchAll(LOGO)].map((m) => nameIn(m[2])))];

/** Puts the logos in; `files` has their addresses by name. */
export const withLogos = (html: string, files: Map<string, string>) =>
  html.replace(LOGO, (all, open: string, name: string) => {
    const file = files.get(nameIn(name));
    return file ? open + file : all;
  });

export const logoKey = key;

/** Links in a preview do nothing: followed, they'd load this app inside it. */
export function forPreview(html: string) {
  const base = '<base target="_blank">';
  const head = /<head(\s[^>]*)?>/i.exec(html);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  const at = head ? head.index + head[0].length : doctype ? doctype[0].length : 0;
  return (doctype ? "" : "<!doctype html>") + html.slice(0, at) + base + html.slice(at);
}
