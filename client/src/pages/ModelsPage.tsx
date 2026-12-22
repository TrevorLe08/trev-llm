import { useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AgentModelsPanel from '@/components/models/AgentModelsPanel.tsx';
import DecisionPanel from '@/components/models/DecisionPanel.tsx';
import EmbeddingPanel from '@/components/models/EmbeddingPanel.tsx';
import ImagePanel from '@/components/models/ImagePanel.tsx';
import OcrModelPanel from '@/components/models/OcrModelPanel.tsx';
import RolesOverview, { useConfiguredRolesCount } from '@/components/models/RolesOverview.tsx';
import TitlePanel from '@/components/models/TitlePanel.tsx';
import VideoPanel from '@/components/models/VideoPanel.tsx';
import VoicePanel from '@/components/models/VoicePanel.tsx';
import { cn } from '@/lib/utils';

// Specialized role views (opened from the overview grid or the quick pill bar inside a role).
const ROLES = [
  ['embedding', 'Embedding', 'Semantic search & reranking for notebooks.'],
  ['image', 'Image', 'Image generation and editing for chats, Trevs and agents.'],
  ['video', 'Video', 'Short video clips for chats, Trevs and agents.'],
  ['voice', 'Voice', 'Speech models that read notebook podcasts aloud.'],
  ['ocr', 'Vision OCR', 'Dedicated vision model for re-reading low-confidence scanned pages (defaults to chat model).'],
  ['title', 'Title', 'Automatic chat naming after the first exchange.'],
  ['decision', 'Decision', 'Auto routing, notebook retries, risky commands & secret checks.'],
  ['agent', 'Agent', 'Dedicated models for Agent planning rounds and subagents.'],
] as const;

// Which model does each job besides chatting, whatever its provider. A provider's own models are on its page
// (Settings → Providers → the provider → Models).
export default function ModelsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const role = ROLES.find(([id]) => id === params.get('tab'));
  const tab = role?.[0];
  const { configured, total } = useConfiguredRolesCount();

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {role ? `Roles · ${role[1]}` : 'Roles'}
            {!role && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 align-middle text-xs font-medium text-muted-foreground tabular-nums">{configured}/{total}</span>}
          </h1>
          <p className="text-sm text-muted-foreground">{role ? role[2] : 'Specialized models assigned to search, pictures, voices, titles, Auto and Agent.'}</p>
        </div>

        {tab && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setParams({}, { replace: true })}>
              <ArrowLeft /> All roles
            </Button>
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Role">
              {ROLES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={tab === id}
                  onClick={() => setParams({ tab: id }, { replace: true })}
                  className={cn('filter-pill cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors', tab === id ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground/80 hover:text-foreground')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'agent' ? (
          <AgentModelsPanel />
        ) : tab === 'title' ? (
          <TitlePanel />
        ) : tab === 'decision' ? (
          <DecisionPanel />
        ) : tab === 'voice' ? (
          <VoicePanel />
        ) : tab === 'ocr' ? (
          <OcrModelPanel />
        ) : tab === 'image' ? (
          <ImagePanel />
        ) : tab === 'video' ? (
          <VideoPanel />
        ) : tab === 'embedding' ? (
          <EmbeddingPanel />
        ) : (
          <RolesOverview
            onOpen={(nextTab, opts) => {
              const search = opts?.role ? `?tab=${nextTab}&role=${opts.role}` : `?tab=${nextTab}`;
              navigate({ pathname: '/models', search, hash: opts?.hash ? `#${opts.hash}` : '' }, { replace: true });
            }}
          />
        )}
      </div>
    </div>
  );
}
