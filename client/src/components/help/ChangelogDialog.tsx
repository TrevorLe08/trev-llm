import { Fragment, useState, type ReactNode } from 'react';
import { ChevronRight, History } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useStore } from '@/state/store.ts';
import type { HelpLang } from './sections.ts';
import { APP_VERSION, CHANGELOG, type ChangelogTag } from './changelog.ts';

type Filter = 'all' | ChangelogTag;

const TAG_META: Record<ChangelogTag, { label: Record<HelpLang, string>; cls: string }> = {
  new: {
    label: { vi: 'Mới', en: 'New' },
    cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  improved: {
    label: { vi: 'Cải thiện', en: 'Improved' },
    cls: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  fixed: {
    label: { vi: 'Sửa lỗi', en: 'Fixed' },
    cls: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
};

const FILTERS: { id: Filter; label: Record<HelpLang, string> }[] = [
  { id: 'all', label: { vi: 'Tất cả', en: 'All' } },
  { id: 'new', label: TAG_META.new.label },
  { id: 'improved', label: TAG_META.improved.label },
  { id: 'fixed', label: TAG_META.fixed.label },
];

/** Renders inline `code` spans safely. */
function renderCode(text: string): ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, i) =>
    part.startsWith('`') && part.endsWith('`') && part.length >= 2 ? (
      <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-foreground">
        {part.slice(1, -1)}
      </code>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Renders inline `code` and **bold** spans (including code inside bold) safely without HTML injection. */
function renderInline(text: string): ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-foreground">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={i} className="font-medium text-foreground">
          {renderCode(part.slice(2, -2))}
        </strong>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Modal showing full Trev LLM release history with collapsible releases and tag filters. */
export default function ChangelogDialog({
  open,
  onOpenChange,
  lang,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: HelpLang;
}) {
  const dark = useStore((st) => st.dark);
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([APP_VERSION]));
  const vi = lang === 'vi';

  const visibleReleases = CHANGELOG.map((rel, idx) => ({
    rel,
    idx,
    items: filter === 'all' ? rel.items : rel.items.filter((it) => it.tag === filter),
  })).filter((entry) => entry.items.length > 0);

  const allExpanded = visibleReleases.length > 0 && visibleReleases.every((e) => expanded.has(e.rel.version));

  const toggleVersion = (version: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(version)) next.delete(version);
      else next.add(version);
      return next;
    });
  };

  const toggleAll = () => {
    if (allExpanded) {
      setExpanded(new Set());
    } else {
      setExpanded(new Set(visibleReleases.map((e) => e.rel.version)));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 space-y-3 border-b bg-muted/20 px-6 py-4 pr-12 text-left">
          <div className="space-y-1">
            <DialogTitle className="flex flex-wrap items-center gap-2 text-lg">
              <History className="size-4 text-primary" />
              <span>{vi ? 'Lịch sử cập nhật' : 'Changelog'}</span>
              <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                v{APP_VERSION}
              </Badge>
            </DialogTitle>
            <DialogDescription>
              {vi
                ? 'Đầy đủ các tính năng mới, cải thiện và sửa lỗi qua từng phiên bản.'
                : 'Complete release notes, improvements, and fixes across versions.'}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={vi ? 'Lọc thay đổi' : 'Filter changes'}>
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={cn(
                    'cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
                    filter === f.id
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-card text-foreground/75 hover:text-foreground',
                  )}
                >
                  {f.label[lang]}
                </button>
              ))}
            </div>
            {filter === 'all' && visibleReleases.length > 1 && (
              <button
                type="button"
                onClick={toggleAll}
                className="cursor-pointer text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {allExpanded ? (vi ? 'Thu gọn' : 'Collapse all') : (vi ? 'Mở tất cả' : 'Expand all')}
              </button>
            )}
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <ol className="relative space-y-6 border-l border-border/80 pl-5">
            {visibleReleases.map(({ rel, idx, items }) => {
              const isLatest = idx === 0;
              const isOpen = filter !== 'all' || expanded.has(rel.version);
              return (
                <li key={rel.version} className="relative space-y-2">
                  <span
                    aria-hidden
                    className={cn(
                      'absolute top-2 -left-[25px] size-2.5 rounded-full ring-4 ring-background',
                      isLatest ? 'bg-primary' : 'bg-muted-foreground/45',
                    )}
                  />
                  <button
                    type="button"
                    onClick={() => filter === 'all' && toggleVersion(rel.version)}
                    aria-expanded={isOpen}
                    className={cn(
                      'group flex w-full flex-col gap-1 rounded-lg text-left transition-colors',
                      filter === 'all' ? 'cursor-pointer' : 'cursor-default',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold tracking-tight tabular-nums group-hover:text-primary">
                        v{rel.version}
                      </span>
                      {isLatest && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-medium text-primary">
                          {vi ? 'Mới nhất' : 'Latest'}
                        </Badge>
                      )}
                      <span className="text-xs text-muted-foreground tabular-nums">{rel.date}</span>
                      <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                        <span>
                          {items.length} {vi ? 'mục' : items.length === 1 ? 'change' : 'changes'}
                        </span>
                        {filter === 'all' && (
                          <ChevronRight className={cn('size-3.5 transition-transform', isOpen && 'rotate-90')} />
                        )}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-muted-foreground">{renderInline(rel.summary[lang])}</p>
                  </button>

                  {isOpen && (
                    <ul className="space-y-2.5 pt-1">
                      {items.map((item, i) => {
                        const meta = TAG_META[item.tag];
                        return (
                          <li key={i} className="flex items-start gap-2.5 text-sm leading-relaxed">
                            <span
                              className={cn(
                                'mt-1 inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-none font-medium',
                                meta.cls,
                              )}
                            >
                              {meta.label[lang]}
                            </span>
                            <div className="min-w-0 flex-1 text-foreground/90">
                              <div>
                                {item.title && (
                                  <strong className="font-medium text-foreground">
                                    {renderCode(item.title[lang])}
                                    {item.text[lang] ? ': ' : ''}
                                  </strong>
                                )}
                                {item.text[lang] ? renderInline(item.text[lang]) : null}
                              </div>
                              {item.details?.[lang]?.length ? (
                                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-muted-foreground">
                                  {item.details[lang].map((sub, si) => (
                                    <li key={si}>{renderInline(sub)}</li>
                                  ))}
                                </ul>
                              ) : null}
                              {item.shot && <img src={`/help-img/${item.shot}-${dark ? 'dark' : 'light'}.png`} alt={item.title?.[lang] ?? ''} loading="lazy" className="mt-2 w-full rounded-lg border" />}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </DialogContent>
    </Dialog>
  );
}
