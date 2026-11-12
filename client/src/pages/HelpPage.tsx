import { Link } from 'react-router';
import { SECTIONS } from '@/components/help/sections.ts';
import { LangToggle, useHelpLang } from '@/components/help/HelpLang.tsx';

// Help index: one card per guide (each has its own address, /help/<id>).
export default function HelpPage() {
  const [lang, setLang] = useHelpLang();
  const vi = lang === 'vi';
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-xl font-semibold flex gap-2"> <img src="../../public/logo/logo.png" alt="logo"  width="24"/> Trev LLM · {vi ? 'Hướng dẫn' : 'Help'}</h1>
            <p className="text-sm text-muted-foreground">{vi ? 'Chọn một phần để xem hướng dẫn chi tiết kèm hình minh họa.' : 'Pick a topic for a detailed guide with screenshots.'}</p>
          </div>
          <div className="ml-auto">
            <LangToggle lang={lang} onPick={setLang} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {SECTIONS.map((s, i) => (
            <Link key={s.id} to={`/help/${s.id}`} className="group flex gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <s.icon className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-medium">
                  <span className="text-muted-foreground">{i + 1}.</span> {s.title[lang]}
                </span>
                <span className="block text-sm text-muted-foreground">{s.summary[lang]}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
