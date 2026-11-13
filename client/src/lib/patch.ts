// A file's diff as git writes it, as one listing for the Code block: the lines kept, taken out ('-') and put in ('+'),
// each with its line number (the old file's for a line taken out), and "⋯" between the parts of the file shown.
// null: no lines to show (a binary file, or nothing differs).
export function patchView(patch: string) {
  const text: string[] = [];
  const gutter: string[] = [];
  let marks = '';
  const push = (line: string, n: string, mark: string) => {
    text.push(line.replace(/\r$/, ''));
    gutter.push(n);
    marks += mark;
  };
  let old = 0;
  let now = 0;
  let started = false;
  for (const l of patch.split('\n')) {
    const part = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (part) {
      if (started) push('⋯', '', ' ');
      [old, now, started] = [+part[1], +part[2], true];
    } else if (!started) continue; // git's lines about the file, before the first part
    else if (l[0] === '-') push(l.slice(1), String(old++), '-');
    else if (l[0] === '+') push(l.slice(1), String(now++), '+');
    else if (l[0] === ' ') {
      push(l.slice(1), String(now++), ' ');
      old++;
    } else if (l.startsWith('…[')) push(l, '', ' '); // the server cut a long diff
    // else "\ No newline at end of file", or the empty end of the text
  }
  return started ? { text: text.join('\n'), gutter, marks } : null;
}

export interface Changed {
  path: string;
  status: string; // git's letter: A added, M changed, D deleted
  add?: number;
  del?: number;
}

export interface Dir {
  name: string;
  path: string;
  dirs: Dir[];
  files: string[]; // full paths
  changed: boolean; // a changed file is in it or below
}

// A folder's listing (folders end with /) as nested folders, with the changed files marked up to the top; a deleted
// file is no longer in the listing, so it is put back in its place to show as deleted.
export function folderTree(listing: string[], changed: Changed[]): Dir {
  const root: Dir = { name: '', path: '', dirs: [], files: [], changed: false };
  const mark = new Set(changed.map((c) => c.path));
  const dirAt = (parts: string[], flag: boolean) => {
    let d = root;
    if (flag) d.changed = true;
    for (const name of parts) {
      let next = d.dirs.find((x) => x.name === name);
      if (!next) d.dirs.push((next = { name, path: d.path ? `${d.path}/${name}` : name, dirs: [], files: [], changed: false }));
      d = next;
      if (flag) d.changed = true;
    }
    return d;
  };
  const seen = new Set<string>();
  for (const p of [...listing, ...changed.map((c) => c.path)]) {
    if (seen.has(p)) continue;
    seen.add(p);
    const parts = p.split('/').filter(Boolean);
    if (p.endsWith('/')) dirAt(parts, false);
    else dirAt(parts.slice(0, -1), mark.has(p)).files.push(p);
  }
  const sort = (d: Dir) => {
    d.dirs.sort((a, b) => a.name.localeCompare(b.name));
    d.files.sort((a, b) => a.localeCompare(b));
    d.dirs.forEach(sort);
  };
  sort(root);
  return root;
}
