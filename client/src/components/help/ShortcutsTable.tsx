import { Fragment, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { comboOf, comboProblem, sameCombo, DEFAULT_HOTKEYS, type Combo, type HotkeyId } from '@/lib/hotkeys.ts';
import { setHotkey, useHotkeys } from '@/state/hotkeys.ts';
import type { HelpLang } from './sections.ts';
import { SHORTCUTS } from './shortcuts.ts';

const T = {
  vi: { press: 'Nhấn phím mới… (Esc để huỷ)', change: 'Bấm để đổi', reset: 'Về phím mặc định', modifier: 'Phải có Ctrl hoặc Alt, để không bấm nhầm khi đang gõ.', taken: 'Phím này đang dùng cho' },
  en: { press: 'Press the new keys… (Esc to cancel)', change: 'Click to change', reset: 'Back to the default keys', modifier: 'It needs Ctrl or Alt, so it does not fire while you type.', taken: 'These keys already do' },
};

const labelOf = (id: HotkeyId, lang: HelpLang) => SHORTCUTS.flatMap((g) => g.items).find((s) => s.id === id)?.label[lang] ?? id;

function Keys({ combo }: { combo: Combo }) {
  return combo.map((k, j) => (
    <Fragment key={j}>
      {j > 0 && <span className="opacity-60">+</span>}
      <kbd className="font-sans text-foreground">{k}</kbd>
    </Fragment>
  ));
}

const CHIP = 'inline-flex items-center gap-1 rounded-full border bg-background/60 px-2.5 py-0.5 text-xs text-muted-foreground';

// The Shortcuts guide's tables: each group a card of rows, the action on the left and its keys as chips on the right
// (one line of chips per way to press it). The global ones (an id) are buttons: click, then press the new keys.
export function ShortcutsTable({ lang }: { lang: HelpLang }) {
  const t = T[lang];
  const keys = useHotkeys();
  const [recording, setRecording] = useState<HotkeyId | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!recording) return;
    // capture, and stopped: the keys being set must not also do what they do now (Sidebar listens on window)
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return void (setRecording(null), setProblem(''));
      const combo = comboOf(e);
      if (!combo) return;
      const why = comboProblem(combo, recording, keys);
      if (why === 'modifier') return setProblem(t.modifier);
      if (why) return setProblem(`${t.taken} “${labelOf(why, lang)}”.`);
      setHotkey(recording, sameCombo(combo, DEFAULT_HOTKEYS[recording]) ? null : combo);
      setRecording(null);
      setProblem('');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, keys, lang, t]);

  return (
    <div className="mt-6 space-y-6">
      {SHORTCUTS.map((g) => (
        <section key={g.title.en}>
          <h2 className="mb-2 text-sm font-medium">{g.title[lang]}</h2>
          <div className="divide-y rounded-xl border bg-card">
            {g.items.map((s) => {
              const id = s.id;
              const now = id ? keys[id] : null;
              const changed = !!id && !sameCombo(keys[id], DEFAULT_HOTKEYS[id]);
              return (
                <div key={s.label.en} className="px-4 py-2.5 text-sm">
                  <div className="flex items-center gap-4">
                    <span className="min-w-0 flex-1">{s.label[lang]}</span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      {id && now ? (
                        <span className="flex items-center gap-1">
                          {changed && (
                            <button type="button" className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setHotkey(id, null)} aria-label={t.reset} title={t.reset}>
                              <RotateCcw className="size-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${CHIP} cursor-pointer hover:border-primary/60 hover:bg-accent ${recording === id ? 'border-primary text-primary' : ''}`}
                            onClick={() => (setProblem(''), setRecording(recording === id ? null : id))}
                            title={t.change}
                            aria-label={`${s.label[lang]}: ${now.join(' + ')}. ${t.change}`}
                          >
                            {recording === id ? t.press : <Keys combo={now} />}
                          </button>
                        </span>
                      ) : (
                        s.keys.map((combo, i) => (
                          <span key={i} className={CHIP}>
                            <Keys combo={combo} />
                          </span>
                        ))
                      )}
                    </span>
                  </div>
                  {recording === id && problem && (
                    <p role="alert" className="mt-1 text-right text-xs text-destructive">
                      {problem}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
