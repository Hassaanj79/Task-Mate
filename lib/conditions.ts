// How the conditions of every kind of automation go together. AND binds first:
// "A and B or C" is "(A and B) or C". The database does the same (migration 0070).

/** "mixed": `or` on a rule says that a new group starts there, and one group is enough. */
export type Match = "all" | "any" | "mixed";
export type Joined<R> = { match: Match; rules: (R & { or?: true })[] };

/** For each rule, whether OR stands before it (else AND). */
export const orsOf = (c: Joined<unknown>): boolean[] =>
  c.rules.map((r, i) => i > 0 && (c.match === "any" || (c.match === "mixed" && r.or === true)));

function join<R>(rules: R[], ors: boolean[]): Joined<R> {
  const between = ors.slice(1);
  const match: Match = !between.includes(true) ? "all" : !between.includes(false) ? "any" : "mixed";
  return {
    match,
    rules: rules.map((r, i) => {
      const bare = { ...r } as R & { or?: true };
      delete bare.or;
      return match === "mixed" && i > 0 && ors[i] ? { ...bare, or: true as const } : bare;
    }),
  };
}

export const setOr = <R>(c: Joined<R>, at: number, or: boolean) => join<R>(c.rules, orsOf(c).map((x, i) => (i === at ? or : x)));

export const setRule = <R>(c: Joined<R>, at: number, rule: R) => join<R>(c.rules.map((r, i) => (i === at ? rule : r)), orsOf(c));

/** Goes on the way the last two are joined. */
export function addRule<R>(c: Joined<R>, rule: R): Joined<R> {
  const ors = orsOf(c);
  return join<R>([...c.rules, rule], [...ors, ors.at(-1) ?? false]);
}

/** Without some of them. Groups stay apart when the first of one goes. */
export function keepRules<R>(c: Joined<R>, keep: (rule: R, i: number) => boolean): Joined<R> {
  const ors = orsOf(c);
  const rules: R[] = [];
  const left: boolean[] = [];
  let apart = false;
  c.rules.forEach((r, i) => {
    apart ||= ors[i];
    if (!keep(r, i)) return;
    rules.push(r);
    left.push(apart);
    apart = false;
  });
  return join<R>(rules, left);
}

/** The rules that have to be true together. One group is enough. */
export function groupsOf<R>(c: Joined<R>): R[][] {
  const ors = orsOf(c);
  const groups: R[][] = [];
  c.rules.forEach((r, i) => (i === 0 || ors[i] ? groups.push([r]) : groups[groups.length - 1].push(r)));
  return groups;
}

export const holds = <R>(c: Joined<R>, ok: (rule: R) => boolean) => c.rules.length === 0 || groupsOf(c).some((g) => g.every(ok));
