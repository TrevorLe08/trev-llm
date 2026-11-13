import { Fragment } from 'react';
import type { HelpLang } from './sections.ts';
import { SHORTCUTS } from './shortcuts.ts';

// The Shortcuts guide's tables: each group a card of rows, the action on the left and its keys as chips on the right
// (one line of chips per way to press it).
export function ShortcutsTable({ lang }: { lang: HelpLang }) {
  return (
    <div className="mt-6 space-y-6">
      {SHORTCUTS.map((g) => (
        <section key={g.title.en}>
          <h2 className="mb-2 text-sm font-medium">{g.title[lang]}</h2>
          <div className="divide-y rounded-xl border bg-card">
            {g.items.map((s) => (
              <div key={s.label.en} className="flex items-center gap-4 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">{s.label[lang]}</span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {s.keys.map((combo, i) => (
                    <span key={i} className="inline-flex items-center gap-1 rounded-full border bg-background/60 px-2.5 py-0.5 text-xs text-muted-foreground">
                      {combo.map((k, j) => (
                        <Fragment key={j}>
                          {j > 0 && <span className="opacity-60">+</span>}
                          <kbd className="font-sans text-foreground">{k}</kbd>
                        </Fragment>
                      ))}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
