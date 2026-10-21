import { useState } from 'react';
import { cn } from '@/lib/utils';
import type { HelpLang } from './sections.ts';

const LANGS: [HelpLang, string][] = [
  ['vi', 'Tiếng Việt'],
  ['en', 'English'],
];

// The reader's language, remembered in this browser.
export function useHelpLang(): [HelpLang, (l: HelpLang) => void] {
  const [lang, setLang] = useState<HelpLang>(() => {
    try {
      return localStorage.getItem('help-lang') === 'en' ? 'en' : 'vi';
    } catch {
      return 'vi';
    }
  });
  return [
    lang,
    (l) => {
      setLang(l);
      try {
        localStorage.setItem('help-lang', l);
      } catch {
        // private mode: the choice just isn't remembered
      }
    },
  ];
}

export function LangToggle({ lang, onPick }: { lang: HelpLang; onPick: (l: HelpLang) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Language">
      {LANGS.map(([l, label]) => (
        <button
          key={l}
          role="tab"
          aria-selected={lang === l}
          onClick={() => onPick(l)}
          className={cn('cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors', lang === l && 'bg-background text-foreground shadow-sm')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
