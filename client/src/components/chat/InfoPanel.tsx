import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronDown, PanelRightClose, Plug, Puzzle } from 'lucide-react';
import { toggleFold, useStore } from '@/state/store.ts';
import { compact } from '@/state/chat.ts';
import { saveModelSettings, useModels, usePrices, useSelectedModel } from '@/state/models.ts';
import { conversationQuery, modelSettingsQuery, notebookQuery, projectQuery, providersQuery, skillsQuery } from '@/api/queries.ts';
import { cacheHitRate, fmtPct, fmtUsd, replyCacheSaved, replyCost } from '@/lib/cost.ts';
import type { Attachment, Message, Params, Stats } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import ContextUsage, { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { PANEL_MIN } from '@/components/layout/PanelHeader.tsx';
import type { StudioSpend } from '@/lib/studio-tokens.ts';
import { FileChip } from '@/components/chat/FileChip.tsx';
import FileTree from '@/components/projects/FileTree.tsx';
import FileViewer from '@/components/projects/FileViewer.tsx';
import { useStudioSpend } from '@/components/notebooks/StudioTokens.tsx';
import CacheWarmthBadge from '@/components/chat/CacheWarmthBadge.tsx';

// A part of the panel; its heading hides or shows it, remembered like the sidebar's sections.
function Section({ id, title, extra, children }: { id: string; title: string; extra?: ReactNode; children: ReactNode }) {
  const key = `info:${id}`;
  const open = !useStore((s) => s.folded.includes(key));
  return (
    <section className="space-y-2.5">
      <h3>
        <button
          type="button"
          onClick={() => toggleFold(key)}
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 text-[0.8125rem] font-medium text-foreground/80 hover:text-foreground"
        >
          <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', !open && '-rotate-90')} />
          <span className="flex-1 text-left">{title}</span>
          {extra}
        </button>
      </h3>
      {open && children}
    </section>
  );
}

// The project's files as this chat's model sees them; open one to read it. Changes are made on the project page.
function Sources({ projectId }: { projectId: string }) {
  const { data } = useQuery(projectQuery(projectId));
  const [opened, setOpened] = useState<string | null>(null);
  if (!data) return null;
  const openedFile = data.files.find((f) => f.path === opened); // by path: a new version has a new id
  return (
    <div className="space-y-1.5">
      {data.files.length ? (
        <div className="-mx-2">
          <FileTree projectId={projectId} files={data.files} folders={data.folders} onOpen={(f) => setOpened(f.path)} readOnly />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">This Trev has no files yet.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {data.files.some((f) => f.ai) && 'Bold: created by the AI. '}
        <Link to={`/trevs/${projectId}`} className="underline hover:text-foreground">
          Manage on the Trev page
        </Link>
      </p>
      {openedFile && <FileViewer projectId={projectId} file={openedFile} onClose={() => setOpened(null)} />}
    </div>
  );
}

const count = (names: string[]) => [...names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>())];

const parse = (args: string): Record<string, unknown> => {
  try {
    return JSON.parse(args) ?? {};
  } catch {
    return {};
  }
};

// What this chat used: skills (by /name or by the AI reading/running them) and MCP tools, each with how often.
function usage(messages: Message[], skillNames: Set<string>) {
  const skills: string[] = [];
  const tools: string[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const name = /^\/([\w.-]+)/.exec(m.content)?.[1];
      if (name && skillNames.has(name)) skills.push(name);
    }
    for (const c of (m.steps ?? []).flatMap((r) => r.calls)) {
      if (c.name.startsWith('skill_')) skills.push(String(parse(c.args).skill ?? '?'));
      else tools.push(c.name.replace(/^mcp__(.+?)__/, '$1 › ').replace(/^project_/, 'Trev › ')); // MCP or the built-in project tools
    }
  }
  return { skills: count(skills), tools: count(tools) };
}

// Subscribes to live streaming context in its own component so InfoPanel does not re-render every frame.
function LiveContext({
  conversationId,
  stats,
  compacted,
  lastModel,
  filesLabel,
  studio,
  onCompact,
  canCompact,
  busy,
}: {
  conversationId?: string;
  stats?: Stats;
  compacted?: boolean;
  lastModel?: string | null;
  filesLabel: string;
  studio?: StudioSpend;
  onCompact?: () => void;
  canCompact: boolean;
  busy: boolean;
}) {
  const { models } = useModels();
  const selectedModel = useSelectedModel();
  const providerId = useStore((s) => s.providerId);
  const { data: allSettings = [] } = useQuery(modelSettingsQuery);
  const ctxNow = useStore((s) => (conversationId && s.streaming?.conversationId === conversationId ? s.streaming.ctx : undefined));
  const live = useStore((s) => (conversationId && s.streaming?.conversationId === conversationId ? s.streaming.live : 0));
  const liveModel = useStore((s) => (conversationId && s.streaming?.conversationId === conversationId ? s.streaming.model : undefined));
  // With Auto there is no selected model: use the window of the model that is answering (or answered).
  const model = selectedModel ?? models.find((m) => m.id === (liveModel ?? lastModel));
  const ctx = model?.loaded[0]?.contextLength ?? model?.maxContext ?? undefined;
  const liveStats = ctxNow ? { ...ctxNow, completionTokens: (ctxNow.completionTokens ?? 0) + Math.round(live) } : stats;
  const baseSetting = allSettings.find((s) => s.providerId === '*');
  const ownSetting = providerId && model?.id ? allSettings.find((s) => s.providerId === providerId && s.model === model.id) : undefined;
  const autoCompactPct = ownSetting?.params.auto_compact_pct ?? baseSetting?.params.auto_compact_pct ?? 90;
  return (
    <ContextUsage
      stats={liveStats}
      compacted={ctxNow ? false : compacted}
      live={!!ctxNow}
      ctx={ctx}
      filesLabel={filesLabel}
      studio={studio}
      onCompact={onCompact}
      canCompact={canCompact}
      busy={busy}
      autoCompactPct={autoCompactPct}
      onAutoCompactChange={
        providerId && model?.id
          ? (pct) => {
              const prev = ownSetting?.params ?? {};
              const { auto_compact_pct: _drop, ...rest } = prev;
              const next: Params = pct === 90 && baseSetting?.params.auto_compact_pct === undefined ? rest : { ...prev, auto_compact_pct: pct };
              void saveModelSettings({ providerId, model: model.id, systemPrompt: ownSetting?.systemPrompt ?? '', params: next });
            }
          : undefined
      }
    />
  );
}

// Right panel of a chat: how full the context is, which skills / MCP tools were used, and which files were sent
// (a project chat takes no attachments: its Sources are listed instead).
// Model settings (system prompt, sampling) live on the provider's Models tab.
// notebook: inside a notebook's left panel (components/notebooks/SourcesPanel.tsx), which lists the sources itself:
// only the context, the skills and the tools. sources={false}: a Trev chat's panel (TrevPanel.tsx) has its files in a tab.
export default function InfoPanel({ conversationId, notebook: inPanel, sources: showSources = true, onClose }: { conversationId?: string; notebook?: boolean; sources?: boolean; onClose?: () => void }) {
  const width = useStore((s) => Math.max(s.paramsWidth, PANEL_MIN));
  const { data: current } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId });
  const { data: skillList = [] } = useQuery(skillsQuery);
  const busy = useStore((s) => !!s.streaming) || !!current?.active;
  const messages = conversationId ? (current?.messages ?? []) : [];
  const lastSummaryIdx = messages.findLastIndex((m) => m.role === 'summary');
  const canCompact = !!conversationId && messages.slice(lastSummaryIdx + 1).length > 0;

  // Context use = what the last reply cost (its prompt + the reply itself) vs. the model's context window.
  // After /compact, until the next reply: what the chat now sends (the summary's own numbers are about the old history).
  const lastReply = messages.findLast((m) => (m.role === 'assistant' && (m.stats?.promptTokens || m.stats?.context)) || (m.role === 'summary' && m.stats?.after));
  const compacted = lastReply?.role === 'summary';
  const { skills, tools } = usage(messages, new Set(skillList.map((s) => s.name)));
  const files: Attachment[] = messages.flatMap((m) => (m.role === 'user' ? m.attachments : []));
  const projectId = current?.conversation.project_id;
  const project = useQuery({ ...projectQuery(projectId ?? ''), enabled: !!projectId }).data;
  const sourceCount = project?.files.length;
  const notebookId = current?.conversation.notebook_id;
  const notebook = useQuery({ ...notebookQuery(notebookId ?? ''), enabled: !!notebookId }).data;
  const sent = messages.findLast((m) => m.stats?.sources)?.stats?.sources;
  const studio = useStudioSpend(notebookId ?? '', conversationId ?? '');
  // What the replies on screen cost, for those whose model has a price (the provider's Models tab → its Settings)
  const prices = usePrices();
  const { data: providers = [] } = useQuery(providersQuery);
  const activeProviderId = useStore((s) => s.providerId);
  // the reply being written counts as it goes (the server's 'spent' after each request)
  const liveSpent = useStore((s) => (conversationId && s.streaming?.conversationId === conversationId ? s.streaming.spent : undefined));
  const liveUsd = liveSpent?.usd;
  const costs = [...messages.flatMap((m) => (m.role === 'assistant' ? (replyCost(m.stats, m.model, prices) ?? []) : [])), ...(liveUsd ? [liveUsd] : [])];
  const chatPrompt = messages.reduce((s, m) => s + (m.role === 'assistant' ? (m.stats?.billed?.prompt ?? 0) : 0), 0) + (liveSpent?.prompt ?? 0);
  const chatCached = messages.reduce((s, m) => s + (m.role === 'assistant' ? (m.stats?.billed?.cached ?? 0) : 0), 0) + (liveSpent?.cached ?? 0);
  const chatHit = cacheHitRate(chatPrompt, chatCached);
  const chatSavedSum =
    messages.reduce((s, m) => s + (m.role === 'assistant' ? (replyCacheSaved(m.stats, m.model, prices) ?? 0) : 0), 0) + (liveSpent?.savedUsd ?? 0);
  const latestCacheMsg = messages.findLast((m) => m.role === 'assistant' && m.stats?.lastCache);
  const latestCacheAt = liveSpent?.at ?? latestCacheMsg?.stats?.lastCache?.at;
  const cacheProviderId = (liveSpent ? activeProviderId : (latestCacheMsg?.stats?.providerId ?? latestCacheMsg?.stats?.billed?.provider)) || activeProviderId;
  const cacheProvider = providers.find((p) => p.id === cacheProviderId);

  const sections = (
    <>
      <Section id="context" title="Context">
        <LiveContext
          conversationId={conversationId}
          stats={compacted ? { context: lastReply.stats!.after } : (lastReply?.stats ?? undefined)}
          compacted={compacted}
          lastModel={lastReply?.model}
          filesLabel={notebookId ? 'Sources' : 'Trev files'}
          studio={notebookId ? studio : undefined}
          onCompact={conversationId ? () => void compact(conversationId, '') : undefined}
          canCompact={canCompact}
          busy={busy}
        />
        {inPanel && sent && (
          <p className="text-xs text-muted-foreground">
            Last reply got {sent.passages} matching passage{sent.passages === 1 ? '' : 's'} (~{fmtTokens(sent.tokens)} tokens)
            {sent.queries?.length ? <>, searching also for {sent.queries.map((q) => `“${q}”`).join(', ')}</> : null}.
          </p>
        )}
        {costs.length > 0 && (
          <p className="text-xs text-muted-foreground">
            This chat cost <span className="font-medium text-foreground">{fmtUsd(costs.reduce((a, b) => a + b, 0))}</span> over {costs.length} priced repl{costs.length === 1 ? 'y' : 'ies'}.
          </p>
        )}
        {chatPrompt > 0 && (chatCached > 0 || cacheProvider?.kind === 'anthropic') && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>
              Cache <span className="font-medium text-foreground">{fmtPct(chatHit ?? 0)}</span> hit
              {chatSavedSum > 0 && <span className="text-emerald-600 dark:text-emerald-400"> · saved {fmtUsd(chatSavedSum)}</span>}
            </span>
            <CacheWarmthBadge providerKind={cacheProvider?.kind} lastAt={latestCacheAt} hasCached={chatCached > 0} />
          </div>
        )}
      </Section>

      {projectId && showSources && (
        <Section id="sources" title="Sources" extra={sourceCount ? <span className="font-normal tabular-nums">{sourceCount}</span> : null}>
          <Sources projectId={projectId} />
        </Section>
      )}

      <Section id="skills" title="Skills used">
        {skills.length ? (
          <ul className="space-y-1 text-sm">
            {skills.map(([name, n]) => (
              <li key={name}>
                <Link to={`/skills/${encodeURIComponent(name)}`} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-accent">
                  <Puzzle className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">×{n}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No skills used yet. Type / in the chat box to pick one.</p>
        )}
      </Section>

      <Section id="tools" title="Tools used">
        {tools.length ? (
          <ul className="space-y-1 text-sm">
            {tools.map(([name, n]) => (
              <li key={name} className="flex items-center gap-2 px-1 py-0.5">
                <Plug className="size-4 shrink-0 text-emerald-500" />
                <span className="min-w-0 flex-1 truncate" title={name}>
                  {name}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">×{n}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No tools called yet.</p>
        )}
      </Section>

      {inPanel || projectId ? null : notebookId ? (
        <Section id="sources" title="Sources" extra={notebook ? <span className="font-normal tabular-nums">{notebook.sources.length}</span> : null}>
          <p className="text-xs text-muted-foreground">
            {notebook && `${notebook.sources.filter((s) => s.selected).length} of ${notebook.sources.length} are ticked: this chat reads those. `}
            {sent && `Last reply got ${sent.passages} matching passage${sent.passages === 1 ? '' : 's'} (~${fmtTokens(sent.tokens)} tokens). `}
            <Link to={`/notebooks/${notebookId}`} className="underline hover:text-foreground">
              Manage on the notebook page
            </Link>
          </p>
        </Section>
      ) : (
        <Section id="files" title="Files sent">
          {files.length ? (
            <ul className="flex flex-col gap-2">
              {files.map((f) => (
                <li key={f.id}>
                  <a href={`/api/uploads/${f.id}`} target="_blank" rel="noreferrer" title={`Open ${f.name}`} className="block rounded-lg hover:opacity-80">
                    <FileChip name={f.name} thumb={f.mime.startsWith('image/') ? `/api/uploads/${f.id}` : undefined} />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No files sent yet.</p>
          )}
        </Section>
      )}
    </>
  );

  if (inPanel) return <div className="space-y-6">{sections}</div>;

  return (
    <aside style={{ width }} className="flex h-full max-w-full flex-col bg-sidebar/50">
      {onClose && (
        <div className="flex shrink-0 items-center justify-between pt-3 pr-3 pb-1 pl-4">
          <span className="text-xs font-medium text-muted-foreground">Info</span>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:bg-sidebar-accent" onClick={onClose} aria-label="Hide info panel" title="Hide info panel">
            <PanelRightClose />
          </Button>
        </div>
      )}
      <div className={cn('min-h-0 flex-1 space-y-6 overflow-y-auto p-4', onClose && 'pt-2')}>{sections}</div>
    </aside>
  );
}
