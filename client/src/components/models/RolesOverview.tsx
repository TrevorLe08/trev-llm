import type { ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Bot, Brain, ChevronRight, Clapperboard, Database, GitBranch, Image as ImageIcon, Sparkles, Tag, Volume2 } from 'lucide-react';
import { embeddingQuery, modelIconsQuery, modelPricesQuery, providersQuery } from '@/api/queries.ts';
import { agentModelsQuery } from '@/components/models/AgentModelsPanel.tsx';
import { decisionQuery } from '@/components/models/DecisionPanel.tsx';
import { rerankQuery } from '@/components/models/EmbeddingPanel.tsx';
import { imageQuery } from '@/components/models/ImagePanel.tsx';
import { videoQuery } from '@/components/models/VideoPanel.tsx';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import { choiceTarget, EP, subProvidersQuery, type ModelChoice, type PickerTab } from '@/components/models/ModelPicker.tsx';
import { priceText } from '@/components/models/PriceEditor.tsx';
import { titleQuery } from '@/components/models/TitlePanel.tsx';
import { voiceQuery } from '@/components/models/VoicePanel.tsx';
import { Badge } from '@/components/ui/badge';
import { modelLabel } from '@/lib/model-name.ts';
import { cn } from '@/lib/utils';

interface RoleCard {
  id: string;
  tab: PickerTab;
  role?: 'plan' | 'sub';
  hash?: string;
  title: string;
  desc: string;
  icon: ComponentType<{ className?: string }>;
  choice: ModelChoice | null | undefined;
  per?: string;
  extra?: string;
  offLabel?: string;
  flexible?: { badge: string; title: string; subtitle: string };
}

export function useConfiguredRolesCount() {
  const { data: embed } = useQuery(embeddingQuery);
  const { data: rerank } = useQuery(rerankQuery);
  const { data: image } = useQuery(imageQuery);
  const { data: video } = useQuery(videoQuery);
  const { data: voice } = useQuery(voiceQuery);
  const { data: title } = useQuery(titleQuery);
  const { data: decision } = useQuery(decisionQuery);
  const { data: agent } = useQuery(agentModelsQuery);
  const list = [embed?.choice, rerank?.choice, image?.choice, video?.choice, voice?.choice, title?.choice, decision?.choice, agent?.plan];
  return { configured: list.filter(Boolean).length, total: list.length };
}

/** 2-column overview grid showing every specialized model role at a glance. */
export default function RolesOverview({ onOpen }: { onOpen: (tab: PickerTab, opts?: { role?: 'plan' | 'sub'; hash?: string }) => void }) {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: subs = [] } = useQuery(subProvidersQuery);
  const { data: icons = [] } = useQuery(modelIconsQuery);
  const { data: prices = [] } = useQuery(modelPricesQuery);

  const { data: embed } = useQuery(embeddingQuery);
  const { data: rerank } = useQuery(rerankQuery);
  const { data: image } = useQuery(imageQuery);
  const { data: video } = useQuery(videoQuery);
  const { data: voice } = useQuery(voiceQuery);
  const { data: title } = useQuery(titleQuery);
  const { data: decision } = useQuery(decisionQuery);
  const { data: agent } = useQuery(agentModelsQuery);

  const pct = embed?.passages ? Math.round((100 * embed.embedded) / embed.passages) : null;
  const roles: RoleCard[] = [
    {
      id: 'embedding',
      tab: 'embedding',
      title: 'Embedding',
      desc: 'Semantic search across notebook sources',
      icon: Database,
      choice: embed?.choice,
      extra: embed?.choice && pct !== null ? `${pct}% indexed` : undefined,
    },
    {
      id: 'rerank',
      tab: 'embedding',
      hash: 'rerank',
      title: 'Reranker',
      desc: 'Re-score top notebook search passages',
      icon: ArrowUpDown,
      choice: rerank?.choice,
    },
    {
      id: 'image',
      tab: 'image',
      title: 'Image',
      desc: 'Generate and edit pictures (image_create)',
      icon: ImageIcon,
      choice: image?.choice,
      per: 'picture',
      extra: image?.choice ? image.aspect : undefined,
    },
    {
      id: 'video',
      tab: 'video',
      title: 'Video',
      desc: 'Make short video clips (video_create)',
      icon: Clapperboard,
      choice: video?.choice,
      per: 'second',
    },
    {
      id: 'voice',
      tab: 'voice',
      title: 'Voice',
      desc: 'Read notebook podcasts aloud',
      icon: Volume2,
      choice: voice?.choice,
    },
    {
      id: 'title',
      tab: 'title',
      title: 'Title',
      desc: 'Name chats after their first exchange',
      icon: Tag,
      choice: title?.choice,
    },
    {
      id: 'decision',
      tab: 'decision',
      title: 'Decision',
      desc: 'Auto routing, risky command & secret checks',
      icon: GitBranch,
      choice: decision?.choice,
    },
    {
      id: 'agent-plan',
      tab: 'agent',
      title: 'Agent · Plan',
      desc: 'Planning & error-recovery rounds',
      icon: Brain,
      choice: agent?.plan,
      offLabel: 'Same model',
    },
    {
      id: 'agent-sub',
      tab: 'agent',
      title: 'Agent · Subagent',
      desc: 'Parallel helpers & Ultracode workers',
      icon: Bot,
      choice: agent?.sub,
      flexible: {
        badge: 'Flexible',
        title: 'Flexible (AI-chosen)',
        subtitle: 'Same model (same / −1 effort) · or model you name',
      },
    },
  ];

  const providerName = (c: ModelChoice) => {
    const t = choiceTarget(c, providers);
    if (t) return t.name;
    if (c.providerId.startsWith(EP)) return subs.find((s) => EP + s.id === c.providerId)?.name;
    return undefined;
  };

  return (
    <div className="grid gap-3.5 md:grid-cols-2">
      {roles.map((r) => {
        const Icon = r.icon;
        const c = r.choice;
        const pickedIcon = c ? icons.find((i) => i.providerId === c.providerId && i.model === c.model)?.icon : undefined;
        const savedPrice = c ? prices.find((p) => p.providerId === c.providerId && p.model === c.model) : undefined;
        const price = priceText(savedPrice, r.per);
        const provider = c ? (providerName(c) ?? 'provider removed') : '';

        return (
          <button
            key={r.id}
            type="button"
            onClick={() => onOpen(r.tab, r.role || r.hash ? { role: r.role, hash: r.hash } : undefined)}
            className="group flex cursor-pointer flex-col justify-between gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition-all hover:border-foreground/25 hover:shadow-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <div className="flex items-start gap-3">
              <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg border', c ? 'border-primary/25 bg-primary/10 text-primary' : 'bg-muted/60 text-muted-foreground')}>
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{r.title}</span>
                  {r.extra && <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-normal">{r.extra}</Badge>}
                </div>
                <p className="truncate text-xs text-muted-foreground">{r.desc}</p>
              </div>
              <Badge variant={c || r.flexible ? 'secondary' : 'outline'} className={cn('shrink-0 gap-1.5 text-[11px]', c || r.flexible ? 'text-foreground' : 'text-muted-foreground')}>
                <span className={cn('size-1.5 rounded-full', c || r.flexible ? 'bg-emerald-500' : 'bg-muted-foreground/50')} />
                {c ? 'Active' : r.flexible ? r.flexible.badge : (r.offLabel ?? 'Off')}
              </Badge>
            </div>

            <div className="flex items-center gap-2.5 border-t pt-3">
              {c ? (
                <>
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/70">
                    <ModelIcon model={c.model} icon={pickedIcon} className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{modelLabel(c.model)}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {provider}
                      {price ? ` · ${price}` : ''}
                    </div>
                  </div>
                </>
              ) : r.flexible ? (
                <>
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10">
                    <Sparkles className="size-4 text-primary" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.flexible.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{r.flexible.subtitle}</div>
                  </div>
                </>
              ) : r.offLabel === 'Same model' ? (
                <>
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10">
                    <Sparkles className="size-4 text-primary" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">Same as chat model</div>
                    <div className="truncate text-xs text-muted-foreground">Uses the run&apos;s chat model</div>
                  </div>
                </>
              ) : (
                <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                  Not configured · Click to assign
                </div>
              )}
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </div>
          </button>
        );
      })}
    </div>
  );
}
