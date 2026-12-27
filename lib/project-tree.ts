/** Projects by the one they belong to; `null` holds the top level. */
export function projectTree<T extends { id: string; parent_id: string | null }>(projects: T[]) {
  // Someone may have access to a sub-project but not to its parent.
  const known = new Set(projects.map((p) => p.id));
  const tree = new Map<string | null, T[]>();
  for (const p of projects) {
    const parent = p.parent_id && known.has(p.parent_id) ? p.parent_id : null;
    tree.set(parent, [...(tree.get(parent) ?? []), p]);
  }
  return tree;
}
