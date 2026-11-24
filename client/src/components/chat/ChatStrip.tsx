import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { useMatch } from 'react-router';
import { Cpu, Lock, PanelLeftOpen, PanelRightClose, PanelRightOpen, RefreshCw, WifiOff } from 'lucide-react';
import { toggleParams, toggleSidebar, useStore } from '@/state/store.ts';
import { loadModel, loadModels, setProvider, unloadModel, useCurrentProvider, useModels } from '@/state/models.ts';
import { providersQuery } from '@/api/queries.ts';
import { useLlamaProgress } from '@/api/llama.ts';
import { isLocal, networkQuery, useOnline } from '@/api/network.ts';
import { useCloudBlock } from '@/state/privacy.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import LlamaLoadDialog, { type LoadTarget } from '@/components/models/LlamaLoadDialog.tsx';
import { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { cn } from '@/lib/utils';

// The strip over the chat box, as Antigravity has its folder and branch there; the app has no top bar, so the chat
// keeps the height. The provider (with its reload and whether it can be reached), a llama.cpp model's loading, then
// what the page adds (`children`: an agent run's folder and buttons), and the info panel's button on the right.
// lockedProviderId: the chat's provider, which cannot change mid-chat. projectId: a Trev whose "local only" rules out
// cloud providers. panel: the page has the info panel (not a notebook, which has its own side panels).
export default function ChatStrip({ lockedProviderId, projectId, panel = true, children }: { lockedProviderId?: string | null; projectId?: string | null; panel?: boolean; children?: React.ReactNode }) {
  // only the fields shown here: the stream itself changes every frame and must not re-render the strip
  const s = useStore(useShallow((st) => ({ providerId: st.providerId, model: st.model, showParams: st.narrow ? st.drawer === 'info' : st.showParams, busy: !!st.streaming })));
  const { data: providers = [] } = useQuery(providersQuery);
  const { models, error: modelsError, loading: modelsLoading } = useModels();
  const provider = useCurrentProvider();
  const model = models.find((m) => m.id === s.model);
  const isLlama = provider?.kind === 'llamacpp';
  const progress = useLlamaProgress(isLlama);
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const locked = providers.find((p) => p.id === lockedProviderId); // a deleted provider does not lock the chat
  const online = useOnline();
  const checked = useQuery(networkQuery).isSuccess; // shown only once the server has really checked
  const cutOff = !online && !!provider && !isLocal(provider); // the chosen provider needs internet that isn't there
  const cloudBlock = useCloudBlock(projectId);
  // on the Agent tab a collapsed sidebar is gone, rail and all (Sidebar.tsx): its button to open it again is here
  const sidebarGone = !!useMatch('/agent/*') && !useStore((st) => (st.narrow ? st.drawer === 'sidebar' : st.showSidebar));
  const icon = 'size-7 text-muted-foreground';

  return (
    // as tall as the provider's name: the strip takes little room above the box
    <div className="flex min-w-0 flex-wrap items-center gap-0.5 px-1.5 pt-0.5 text-xs">
      {sidebarGone && (
        <Button variant="ghost" size="icon-sm" className={icon} onClick={toggleSidebar} aria-label="Open sidebar" title="Open sidebar (Ctrl+B)">
          <PanelLeftOpen />
        </Button>
      )}
      <Select value={s.providerId} onValueChange={(v) => void setProvider(v)} disabled={s.busy || !!locked}>
        <SelectTrigger
          aria-label="Provider"
          title={locked ? `This chat uses ${locked.name}. Start a new chat to switch providers.` : 'The provider of the models'}
          className="h-7 w-auto max-w-56 gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-sm font-medium shadow-none hover:bg-foreground/5 dark:bg-transparent dark:hover:bg-foreground/5"
        >
          {locked && <Lock className="size-3.5" />}
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {providers.map((p) => (
            <SelectItem
              key={p.id}
              value={p.id}
              disabled={(!online || !!cloudBlock) && !isLocal(p)}
              title={isLocal(p) ? 'Local: runs on this computer, nothing leaves it' : cloudBlock ? `${cloudBlock}: cloud providers can't be used` : 'Cloud: messages and files are sent over the internet'}
            >
              <ProviderIcon provider={p} className="size-4" />
              {!online && !isLocal(p) && <WifiOff className="size-3.5 text-destructive" />}
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="ghost" size="icon-sm" className={icon} onClick={() => void loadModels()} aria-label="Reload model list" title="Reload the provider's model list">
        <RefreshCw className={cn('size-3.5', modelsLoading && 'animate-spin')} />
      </Button>
      {checked && online && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" role="status" aria-label="Online" title="Connected to the internet" />}
      {!online && (
        <span
          role="status"
          className={cn('flex items-center gap-1 rounded-md px-2 py-0.5 font-medium', cutOff ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground')}
          title={cutOff ? `No internet: ${provider!.name} can't be reached. Switch to a local provider (llama.cpp) or start a new chat with one.` : 'No internet connection. Local models still work.'}
        >
          <WifiOff className="size-3.5" /> Offline
        </span>
      )}
      {/* a llama.cpp model is loaded into memory before it answers */}
      {isLlama && model && (
        <>
          {model.loaded.length ? (
            <Badge variant="success">Loaded{model.loaded[0].contextLength ? ` · ctx ${model.loaded[0].contextLength.toLocaleString()}` : ''}</Badge>
          ) : model.state === 'loading' ? (
            <Badge variant="warning">Loading{progress[model.id] !== undefined ? ` ${progress[model.id]}%` : '…'}</Badge>
          ) : (
            <Badge variant="warning">Not loaded</Badge>
          )}
          {model.loaded.length ? (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void unloadModel(model.id)} disabled={s.busy}>
              Unload
            </Button>
          ) : (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void loadModel({ model: model.id })} disabled={model.state === 'loading'}>
              Load
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" className={icon} onClick={() => setLoadCfg({ model: model.id, title: `Load settings: ${model.id}`, maxContext: model.maxContext })} aria-label="Model load settings (context, GPU, KV cache…)" title="Model load settings (context, GPU, KV cache…)">
            <Cpu />
          </Button>
        </>
      )}
      {modelsError && <span className="min-w-0 truncate text-destructive" title={modelsError}>{modelsError}</span>}
      {children ?? <span className="flex-1" />}
      {panel && (
        <Button variant="ghost" size="icon-sm" className={icon} onClick={toggleParams} aria-label={s.showParams ? 'Hide info panel' : 'Show info panel'} title={s.showParams ? 'Hide info panel' : 'Show info panel'}>
          {s.showParams ? <PanelRightClose /> : <PanelRightOpen />}
        </Button>
      )}
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
    </div>
  );
}
