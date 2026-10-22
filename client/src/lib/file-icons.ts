import { FOLDER, FOLDER_OPEN } from '@/lib/file-icon-map.ts';
import { fileIconName } from '@/lib/file-icon-name.ts';

// The SVGs from Material Icon Theme (assets/file-icons, made by scripts/file-icons.mjs), as URLs: each one is loaded
// only when an icon of that type is shown.
const urls = import.meta.glob<string>('../assets/file-icons/*.svg', { eager: true, query: '?no-inline', import: 'default' });
const url = (name: string) => urls[`../assets/file-icons/${name}.svg`];

export const fileIconUrl = (fileName: string) => url(fileIconName(fileName));
export const folderIconUrl = (open: boolean) => url(open ? FOLDER_OPEN : FOLDER);
