import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronDown, Plug, Puzzle } from 'lucide-react';
import { toggleFold, useStore } from '@/state/store.ts';
import { useModels, useSelectedModel } from '@/state/models.ts';
import { conversationQuery, notebookQuery, projectQuery, skillsQuery } from '@/api/queries.ts';
import type { Attachment, Message, ProjectView } from '@/types.ts';
import { cn } from '@/lib/utils';
import ContextUsage, { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileChip } from '@/components/chat/FileChip.tsx';
import FileTree from '@/components/projects/FileTree.tsx';
import FileViewer from '@/components/projects/FileViewer.tsx';
import { ProviderModelIcon } from '@/components/models/ModelIcon.tsx';
import { useStudioSpend } from '@/components/notebooks/StudioTokens.tsx';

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
          className="flex w-full items-center gap-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase hover:text-foreground"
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
  const openedFile = data.files.find((f) => f.id === opened);
  return (
    <div className="space-y-1.5">
      {data.files.length ? (
        <div className="-mx-2">
          <FileTree projectId={projectId} files={data.files} folders={data.folders} onOpen={(f) => setOpened(f.id)} readOnly />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">This project has no files yet.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {data.files.some((f) => f.ai) && 'Bold: created by the AI. '}
        <Link to={`/projects/${projectId}`} className="underline hover:text-foreground">
          Manage on the project page
        </Link>
      </p>
      {openedFile && <FileViewer projectId={projectId} file={openedFile} onClose={() => setOpened(null)} />}
    </div>
  );
}

type HelperUse = { model: string; tasks: number; tokens: number };

const HELPER_COLORS = ['bg-sky-500', 'bg-violet-500', 'bg-emerald-500', 'bg-orange-500', 'bg-pink-500'];

// Like the Context panel, for the helpers: where their tokens went. They fill no window of their own, so the bar is
// split by helper instead.
function HelperUsage({ helpers, project }: { helpers: [string, HelperUse][]; project?: ProjectView }) {
  const total = helpers.reduce((n, [, h]) => n + h.tokens, 0);
  const tasks = helpers.reduce((n, [, h]) => n + h.tasks, 0);
  const rows = helpers.map(([name, h], i) => ({ name, ...h, color: HELPER_COLORS[i % HELPER_COLORS.length], providerId: project?.helpers.find((x) => x.name === name)?.providerId }));
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{fmtTokens(total)} tokens</span>
        <span className="text-muted-foreground tabular-nums">
          ×{tasks} task{tasks > 1 ? 's' : ''}
        </span>
      </div>
      <div className="flex h-1.5 gap-px overflow-hidden rounded-full bg-muted">
        {rows
          .filter((r) => r.tokens > 0)
          .map((r) => (
            <div key={r.name} className={r.color} style={{ width: `${(r.tokens / total) * 100}%` }} title={`${r.name}: ${r.tokens.toLocaleString()}`} />
          ))}
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-2" title={`${r.name} (${r.model}): ${r.tasks} task${r.tasks > 1 ? 's' : ''}`}>
            <span className={cn('size-2.5 shrink-0 rounded-[3px]', r.color)} />
            <ProviderModelIcon providerId={r.providerId} model={r.model} className="size-3.5" />
            <span className="min-w-0 flex-1 truncate">
              {r.name} <span className="text-muted-foreground">{r.model}</span>
            </span>
            <span className="text-muted-foreground tabular-nums">{fmtTokens(r.tokens)}</span>
            <span className="w-10 text-right font-medium tabular-nums">{total ? `${((r.tokens / total) * 100).toFixed(1)}%` : ''}</span>
          </li>
        ))}
      </ul>
      <p className="text-[0.6875rem] text-muted-foreground">Tokens the helpers spent in this chat (their own reads, billed by their providers). Not part of the Context above, which only counts what this chat's model receives.</p>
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

// What this chat used: skills (by /name or by the AI reading/running them) and MCP tools, each with how often;
// and the helpers that got tasks (delegate), with the tokens they spent (shown in a project chat's "Helper context").
function usage(messages: Message[], skillNames: Set<string>) {
  const skills: string[] = [];
  const tools: string[] = [];
  const helpers = new Map<string, HelperUse>();
  for (const m of messages) {
    if (m.role === 'user') {
      const name = /^\/([\w.-]+)/.exec(m.content)?.[1];
      if (name && skillNames.has(name)) skills.push(name);
    }
    for (const c of (m.steps ?? []).flatMap((r) => r.calls)) {
      if (c.name.startsWith('skill_')) skills.push(String(parse(c.args).skill ?? '?'));
      else tools.push(c.name.replace(/^mcp__(.+?)__/, '$1 › ').replace(/^project_/, 'project › ')); // MCP or the built-in project tools
      for (const h of c.helpers ?? []) {
        const n = helpers.get(h.helper) ?? { model: h.model, tasks: 0, tokens: 0 };
        helpers.set(h.helper, { model: h.model, tasks: n.tasks + 1, tokens: n.tokens + (h.tokens ?? 0) });
      }
    }
  }
  return { skills: count(skills), tools: count(tools), helpers: [...helpers] };
}

// Right panel of a chat: how full the context is, which skills / MCP tools were used, and which files were sent
// (in a project chat, which helpers worked and the tokens they spent: such a chat takes no attachments).
// Model settings (system prompt, sampling) live on the Models page.
// notebook: inside a notebook's left panel (components/notebooks/SourcesPanel.tsx), which lists the sources itself:
// only the context, the skills and the tools.
export default function InfoPanel({ conversationId, notebook: inPanel }: { conversationId?: string; notebook?: boolean }) {
  const width = useStore((s) => s.paramsWidth);
  const { data: current } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId });
  const { data: skillList = [] } = useQuery(skillsQuery);
  const { models } = useModels();
  const messages = conversationId ? (current?.messages ?? []) : [];

  // Context use = what the last reply cost (its prompt + the reply itself) vs. the model's context window.
  // a /compact summary's numbers are about the old history, not what the chat now sends
  const lastReply = messages.findLast((m) => m.role === 'assistant' && (m.stats?.promptTokens || m.stats?.context));
  // With Auto there is no selected model: use the window of the model that actually answered.
  const model = useSelectedModel() ?? models.find((m) => m.id === lastReply?.model);
  const ctx = model?.loaded[0]?.contextLength ?? model?.maxContext ?? undefined;
  const { skills, tools, helpers } = usage(messages, new Set(skillList.map((s) => s.name)));
  const files: Attachment[] = messages.flatMap((m) => (m.role === 'user' ? m.attachments : []));
  const projectId = current?.conversation.project_id;
  const project = useQuery({ ...projectQuery(projectId ?? ''), enabled: !!projectId }).data;
  const sourceCount = project?.files.length;
  const notebookId = current?.conversation.notebook_id;
  const notebook = useQuery({ ...notebookQuery(notebookId ?? ''), enabled: !!notebookId }).data;
  const sent = messages.findLast((m) => m.stats?.sources)?.stats?.sources;
  const studio = useStudioSpend(notebookId ?? '', conversationId ?? '');

  const Root = inPanel ? 'div' : 'aside';
  return (
    <Root style={inPanel ? undefined : { width }} className={inPanel ? 'space-y-6' : 'h-full space-y-6 overflow-y-auto bg-sidebar/50 p-4'}>
      <Section id="context" title="Context">
        <ContextUsage stats={lastReply?.stats ?? undefined} ctx={ctx} filesLabel={notebookId ? 'Sources' : 'Project files'} studio={notebookId ? studio : undefined} />
        {inPanel && sent && <p className="text-xs text-muted-foreground">Last reply got {sent.passages} matching passage{sent.passages === 1 ? '' : 's'} (~{fmtTokens(sent.tokens)} tokens).</p>}
      </Section>

      {projectId && (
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

      {inPanel ? null : projectId ? (
        <Section id="helpers" title="Helper context">
          {helpers.length ? (
            <HelperUsage helpers={helpers} project={project} />
          ) : project?.helpers.length ? (
            <p className="text-xs text-muted-foreground">No helper has worked in this chat yet. Type /helper to run one, or the AI may call one itself.</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              This project has no helpers.{' '}
              <Link to={`/projects/${projectId}`} className="underline hover:text-foreground">
                Add one on the project page
              </Link>
            </p>
          )}
        </Section>
      ) : notebookId ? (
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
    </Root>
  );
}
