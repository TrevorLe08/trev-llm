import { FILE, FILE_EXTS, FILE_NAMES } from './file-icon-map.ts';

// The Material Icon Theme icon for a file, as VS Code picks it: by its whole name ("package.json", ".gitignore",
// "Dockerfile"), else by its longest known extension ("app.test.ts" → test.ts before ts), else the plain file icon.
export function fileIconName(path: string) {
  const name = path.replace(/^.*[\\/]/, '').toLowerCase();
  if (FILE_NAMES[name]) return FILE_NAMES[name];
  for (let i = name.indexOf('.'); i >= 0; i = name.indexOf('.', i + 1)) {
    const icon = FILE_EXTS[name.slice(i + 1)];
    if (icon) return icon;
  }
  return FILE;
}
