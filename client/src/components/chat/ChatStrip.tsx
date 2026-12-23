import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { Cpu, Lock, WifiOff } from 'lucide-react';
import { useStore } from '@/state/store.ts';
import { loadModel, setProvider, unloadModel, useCurrentProvider, useModels } from '@/state/models.ts';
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
// keeps the height. The provider (a dot on it when online; its model list reloads from the model picker), a llama.cpp
// model's loading, then what the page adds (`children`: an agent run's folder and buttons).
// lockedProviderId: the chat's provider, which limits switching to providers of the same privacy class (cloud <-> cloud,
// local <-> local). projectId: a Trev whose "local only" rules out cloud providers.
export default function ChatStrip({ lockedProviderId, projectId, children }: { lockedProviderId?: string | null; projectId?: string | null; children?: React.ReactNode }) {
  // only the fields shown here: the stream itself changes every frame and must not re-render the strip
  const s = useStore(useShallow((st) => ({ providerId: st.providerId, model: st.model, busy: !!st.streaming })));
  const { data: providers = [] } = useQuery(providersQuery);
  const { models, error: modelsError } = useModels();
  const provider = useCurrentProvider();
  const model = models.find((m) => m.id === s.model);
  const isLlama = provider?.kind === 'llamacpp';
  const progress = useLlamaProgress(isLlama);
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const locked = providers.find((p) => p.id === lockedProviderId); // a deleted provider does not lock the chat
  const lockedLocal = locked ? isLocal(locked) : null;
  const canSwitch = !locked || providers.some((p) => p.id !== locked.id && isLocal(p) === lockedLocal);
  const online = useOnline();
  const checked = useQuery(networkQuery).isSuccess; // shown only once the server has really checked
  const cutOff = !online && !!provider && !isLocal(provider); // the chosen provider needs internet that isn't there
  const cloudBlock = useCloudBlock(projectId);
  const icon = 'size-7 text-muted-foreground';

  return (
    // as tall as the provider's name: the strip takes little room above the box
    <div className="flex min-w-0 flex-wrap items-center gap-0.5 px-1.5 pt-0.5 text-xs">
      <Select value={s.providerId} onValueChange={(v) => void setProvider(v)} disabled={s.busy}>
        <SelectTrigger
          aria-label="Provider"
          title={`${
            locked
              ? lockedLocal
                ? 'Local chat: you can switch between local providers. Start a new chat for cloud providers.'
                : 'Cloud chat: you can switch between cloud providers. Start a new chat for local providers.'
              : 'The provider of the models'
          }${checked && online ? ' · online' : ''}`}
          className="h-7 w-auto max-w-56 gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-sm font-medium shadow-none hover:bg-foreground/5 dark:bg-transparent dark:hover:bg-foreground/5"
        >
          {locked && !canSwitch && <Lock className="size-3.5" />}
          <SelectValue />
          {checked && online && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
        </SelectTrigger>
        <SelectContent>
          {providers.filter((p) => p.kind !== 'sdcpp').map((p) => {
            const wrongClass = lockedLocal !== null && isLocal(p) !== lockedLocal;
            return (
              <SelectItem
                key={p.id}
                value={p.id}
                disabled={wrongClass || ((!online || !!cloudBlock) && !isLocal(p))}
                title={
                  wrongClass
                    ? lockedLocal
                      ? 'This chat uses local providers. Start a new chat to use a cloud provider.'
                      : 'This chat uses cloud providers. Start a new chat to use a local provider.'
                    : isLocal(p)
                      ? 'Local: runs on this computer, nothing leaves it'
                      : cloudBlock
                        ? `${cloudBlock}: cloud providers can't be used`
                        : 'Cloud: messages and files are sent over the internet'
                }
              >
                <ProviderIcon provider={p} className="size-4" />
                {wrongClass && <Lock className="size-3.5 text-muted-foreground" />}
                {!online && !isLocal(p) && <WifiOff className="size-3.5 text-destructive" />}
                {p.name}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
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
      {children}
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
    </div>
  );
}
