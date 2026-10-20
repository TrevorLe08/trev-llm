import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Plug, Puzzle } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { useModels, useSelectedModel } from '@/state/models.ts';
import { conversationQuery, skillsQuery } from '@/api/queries.ts';
import type { Attachment, Message } from '@/types.ts';
import ContextUsage from '@/components/chat/ContextUsage.tsx';
import { FileChip } from '@/components/chat/FileChip.tsx';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2.5">
    <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
    {children}
  </section>
);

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
      else tools.push(c.name.replace(/^mcp__(.+?)__/, '$1 › '));
    }
  }
  return { skills: count(skills), tools: count(tools) };
}

// Right panel of a chat: how full the context is, which skills / MCP tools were used, which files were sent.
// Model settings (system prompt, sampling) live on the Models page.
export default function InfoPanel({ conversationId }: { conversationId?: string }) {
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
  const { skills, tools } = usage(messages, new Set(skillList.map((s) => s.name)));
  const files: Attachment[] = messages.flatMap((m) => (m.role === 'user' ? m.attachments : []));

  return (
    <aside style={{ width }} className="h-full space-y-6 overflow-y-auto bg-sidebar/50 p-4">
      <Section title="Context">
        <ContextUsage stats={lastReply?.stats ?? undefined} ctx={ctx} />
      </Section>

      <Section title="Skills used">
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

      <Section title="MCP used">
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
          <p className="text-xs text-muted-foreground">No MCP tools called yet.</p>
        )}
      </Section>

      <Section title="Files sent">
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
    </aside>
  );
}
