import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { SECTIONS } from '@/components/help/sections.ts';
import { GUIDES } from '@/components/help/guides.ts';
import { LangToggle, useHelpLang } from '@/components/help/HelpLang.tsx';
import { StudioDemo } from '@/components/help/StudioDemo.tsx';
import { ShortcutsTable } from '@/components/help/ShortcutsTable.tsx';
import { shortcutsIntro } from '@/components/help/shortcuts.ts';
import Markdown from '@/components/chat/Markdown.tsx';
import { useStore } from '@/state/store.ts';
import { cn } from '@/lib/utils';

// One guide at /help/<id>: list of topics on the left, the guide, then previous / next.
export default function HelpSectionPage() {
  const { section } = useParams();
  const [lang, setLang] = useHelpLang();
  const dark = useStore((s) => s.dark);
  const navigate = useNavigate();
  const i = SECTIONS.findIndex((s) => s.id === section);
  if (i < 0) return <Navigate to="/help" replace />;
  const s = SECTIONS[i];
  const vi = lang === 'vi';
  // ![alt](help:name) is a screenshot; pick the one that matches the theme
  const text = GUIDES[s.id][lang].replace(/\(help:([\w-]+)\)/g, (_, name) => `(/help-img/${name}-${dark ? 'dark' : 'light'}.png)`);
  const prev = SECTIONS[i - 1];
  const next = SECTIONS[i + 1];

  // links between guides (/help/…) change page inside the app instead of reloading it
  const onClick = (e: React.MouseEvent) => {
    const href = (e.target as HTMLElement).closest('a')?.getAttribute('href');
    if (!href?.startsWith('/') || href.startsWith('//') || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  };

  return (
    <div className="flex-1 overflow-y-auto" key={s.id}>
      <div className="mx-auto flex max-w-5xl gap-10 px-6 py-10">
        <nav className="sticky top-10 hidden max-h-[calc(100dvh-3rem)] w-52 shrink-0 space-y-0.5 self-start overflow-y-auto rounded-xl border bg-card p-2 lg:block" aria-label={vi ? 'Các phần hướng dẫn' : 'Guides'}>
          <Link to="/help" className="mb-2 flex items-center gap-1.5 px-2 pt-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> {vi ? 'Tất cả hướng dẫn' : 'All guides'}
          </Link>
          {SECTIONS.map((x) => (
            <Link
              key={x.id}
              to={`/help/${x.id}`}
              aria-current={x.id === s.id ? 'page' : undefined}
              className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground', x.id === s.id && 'bg-accent font-medium text-foreground')}
            >
              <x.icon className="size-4 shrink-0" /> <span className="truncate">{x.title[lang]}</span>
            </Link>
          ))}
        </nav>

        <article className="min-w-0 max-w-3xl flex-1">
          <Link to="/help" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground lg:hidden">
            <ArrowLeft className="size-3.5" /> {vi ? 'Tất cả hướng dẫn' : 'All guides'}
          </Link>
          <div className="mb-5 flex flex-wrap items-start gap-3">
            <div>
              <h1 className="flex items-center gap-2.5 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
                <s.icon className="size-6 text-muted-foreground" /> {s.title[lang]}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{s.summary[lang]}</p>
            </div>
            <div className="ml-auto">
              <LangToggle lang={lang} onPick={setLang} />
            </div>
          </div>

          <div lang={lang} data-selectable onClick={onClick} className="[&_button:has(>img)]:max-w-full [&_button:has(>img)]:items-start [&_img]:max-h-[28rem] [&_img]:max-w-full [&_img]:border [&_img]:shadow-sm [&_img]:rounded-lg">
            {/* {{studio:<kind>}} splits the guide: a sample Studio item drawn by the real view sits there */}
            {/* the shortcuts guide: its tables drawn as keys (its text form is for the agent's app_help) */}
            {s.id === 'shortcuts' ? (
              <>
                <Markdown text={shortcutsIntro(lang)} />
                <ShortcutsTable lang={lang} />
              </>
            ) : (
              text.split(/\{\{studio:(\w+)\}\}/).map((part, k) => (k % 2 ? <StudioDemo key={k} kind={part} lang={lang} /> : <Markdown key={k} text={part} />))
            )}
          </div>

          <div className="mt-10 grid gap-3 border-t pt-6 sm:grid-cols-2">
            {prev ? (
              <Link to={`/help/${prev.id}`} className="flex items-center gap-3 rounded-xl border bg-card p-3 hover:bg-accent">
                <ArrowLeft className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block text-xs text-muted-foreground">{vi ? 'Trước' : 'Previous'}</span>
                  <span className="block truncate font-medium">{prev.title[lang]}</span>
                </span>
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link to={`/help/${next.id}`} className="flex items-center justify-end gap-3 rounded-xl border bg-card p-3 text-right hover:bg-accent">
                <span className="min-w-0">
                  <span className="block text-xs text-muted-foreground">{vi ? 'Tiếp theo' : 'Next'}</span>
                  <span className="block truncate font-medium">{next.title[lang]}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
