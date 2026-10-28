import { DataTable, Faq, KeyPoints, StudyGuide, SummaryView } from '@/components/notebooks/StudyViews.tsx';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { studioDemos, type StudioDemoKind } from './studio-demos.ts';
import type { HelpLang } from './sections.ts';

// A sample Studio item drawn by the real view, for {{studio:<kind>}} in a guide. Summary and study guide get a box of
// fixed height like Studio's dialog, so their two panes scroll apart.
export function StudioDemo({ kind, lang }: { kind: string; lang: HelpLang }) {
  const d = studioDemos(lang);
  const id = `help-demo-${kind}-${lang}`; // where ticks are kept, apart from real items
  const view = (() => {
    switch (kind as StudioDemoKind) {
      case 'keypoints':
        return <KeyPoints id={id} {...d.keypoints} onAsk={compose} />;
      case 'summary':
        return <SummaryView {...d.summary} onAsk={compose} />;
      case 'faq':
        return <Faq {...d.faq} onAsk={compose} />;
      case 'studyguide':
        return <StudyGuide id={id} {...d.studyguide} onAsk={compose} />;
      case 'table':
        return <DataTable {...d.table} />;
    }
  })();
  if (!view) return null;
  const split = kind === 'summary' || kind === 'studyguide';
  return (
    <div className="my-4 rounded-xl border bg-card p-4 text-card-foreground shadow-xs">
      <p className="mb-3 font-semibold">{d[kind as StudioDemoKind].title}</p>
      {split ? <div className="@container flex h-[34rem] flex-col overflow-x-hidden overflow-y-auto">{view}</div> : view}
    </div>
  );
}
