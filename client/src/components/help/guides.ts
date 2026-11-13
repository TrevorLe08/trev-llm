import type { HelpLang } from './sections.ts';
import { gallery } from './gallery.ts';
import { shortcutsGuide } from './shortcuts.ts';
import { VI } from './guides-vi.ts';
import { EN } from './guides-en.ts';

// The Help guides (Markdown), one per section id and language: the text is in guides-vi.ts and guides-en.ts, the
// interactive UI gallery in gallery.ts. The agent's app_help tool reads them too (server/src/agent/app.ts).
export const GUIDES: Record<string, Record<HelpLang, string>> = {
  ...Object.fromEntries(Object.keys(VI).map((id) => [id, { vi: VI[id], en: EN[id] }])),
  'ui-gallery': { vi: gallery('vi'), en: gallery('en') },
  shortcuts: { vi: shortcutsGuide('vi'), en: shortcutsGuide('en') },
};
