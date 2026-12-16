import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, History } from 'lucide-react';
import { GROUPS, SECTIONS } from '@/components/help/sections.ts';
import { LangToggle, useHelpLang } from '@/components/help/HelpLang.tsx';
import { APP_VERSION } from '@/components/help/changelog.ts';
import ChangelogDialog from '@/components/help/ChangelogDialog.tsx';

// Help index: the guides under three headings, each a row that opens /help/<id>.
export default function HelpPage() {
  const [lang, setLang] = useHelpLang();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const vi = lang === 'vi';
  return (
    <div className="flex-1 overflow-y-auto px-6 py-10">
      <div className="mx-auto max-w-4xl">
        <header className="mb-10 flex flex-wrap items-end gap-4">
          <div className="mr-auto">
            <h1 className="flex items-center gap-2.5 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
              <img src="/logo/logo.png" alt="" width="28" height="28" /> {vi ? 'Hướng dẫn' : 'Help'}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{vi ? 'Cách dùng Trev LLM, từ thêm model tới giao việc cho Agent.' : 'How to use Trev LLM, from adding a model to giving the Agent a job.'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setChangelogOpen(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border bg-card/80 px-3 text-sm font-medium text-foreground/85 transition-colors hover:bg-accent hover:text-foreground"
            >
              <History className="size-4 text-muted-foreground" />
              <span>Changelog</span>
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">v{APP_VERSION}</span>
            </button>
            <LangToggle lang={lang} onPick={setLang} />
          </div>
        </header>

        <ChangelogDialog open={changelogOpen} onOpenChange={setChangelogOpen} lang={lang} />

        <div className="space-y-10">
          {GROUPS.map((g, gi) => (
            <section key={gi} aria-labelledby={`help-group-${gi}`}>
              <h2 id={`help-group-${gi}`} className="mb-3 text-sm font-medium text-muted-foreground">
                {g[lang]}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {SECTIONS.filter((s) => s.group === gi).map((s) => (
                  <Link key={s.id} to={`/help/${s.id}`} className="group flex items-start gap-3 rounded-xl border bg-card px-3 py-3 transition-colors hover:bg-accent">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors group-hover:text-primary">
                      <s.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.9375rem] font-medium">{s.title[lang]}</span>
                      <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{s.summary[lang]}</span>
                    </span>
                    <ChevronRight className="mt-1.5 size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-muted-foreground" />
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
