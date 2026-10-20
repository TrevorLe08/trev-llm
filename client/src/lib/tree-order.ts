// Sort order for a flat list of paths shown as a tree ("dir/" marks folders): at every level folders come first,
// then SKILL.md, then the rest by name (case-insensitive, numbers in order).
export function treeOrder(a: string, b: string): number {
  if (a === b) return 0;
  const pa = a.replace(/\/$/, '').split('/');
  const pb = b.replace(/\/$/, '').split('/');
  let i = 0;
  while (pa[i] === pb[i]) i++;
  if (i >= pa.length) return -1; // a is a folder containing b
  if (i >= pb.length) return 1;
  const dirA = i < pa.length - 1 || a.endsWith('/');
  const dirB = i < pb.length - 1 || b.endsWith('/');
  if (dirA !== dirB) return dirA ? -1 : 1;
  if (i === 0 && (pa[0] === 'SKILL.md') !== (pb[0] === 'SKILL.md')) return pa[0] === 'SKILL.md' ? -1 : 1;
  return pa[i].localeCompare(pb[i], undefined, { sensitivity: 'base', numeric: true });
}
