// Messages form a tree: editing or regenerating adds a sibling; the visible chat is the path root -> leaf.
export interface TreeNode {
  id: string;
  parent_id: string | null;
}

// Nodes must be ordered oldest first.
export function pathTo<T extends TreeNode>(nodes: T[], leafId: string | null): T[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const path: T[] = [];
  for (let n = leafId ? byId.get(leafId) : undefined; n; n = n.parent_id ? byId.get(n.parent_id) : undefined) path.push(n);
  return path.reverse();
}

export function children<T extends TreeNode>(nodes: T[], parentId: string | null): T[] {
  return nodes.filter((n) => n.parent_id === parentId);
}

// The latest /compact summary on a path stands in for everything before it: returns it and the messages after it.
export function afterSummary<T extends { role: string; content: string }>(path: T[]): { summary: string; rest: T[] } {
  const i = path.findLastIndex((m) => m.role === 'summary' && m.content.trim());
  return i < 0 ? { summary: '', rest: path.filter((m) => m.role !== 'summary') } : { summary: path[i].content, rest: path.slice(i + 1).filter((m) => m.role !== 'summary') };
}

// Follow the newest child down to a leaf.
export function descend<T extends TreeNode>(nodes: T[], fromId: string): string {
  let id = fromId;
  for (let kids = children(nodes, id); kids.length; kids = children(nodes, id)) id = kids[kids.length - 1].id;
  return id;
}
