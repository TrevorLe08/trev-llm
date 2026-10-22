import { FILE, FILE_ICONS } from './file-icon-map.ts';

// The Material Icon Theme icon for a file name: by its extension ("report.DOCX" → word), else the plain file icon.
export const fileIconName = (name: string) => FILE_ICONS[/\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''] ?? FILE;
