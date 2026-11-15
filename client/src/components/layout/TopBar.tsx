import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { CheckCircle2, Cpu, Eye, FlaskConical, Lock, PanelLeftOpen, SlidersHorizontal, Sparkles, Star, PanelRightClose, PanelRightOpen, RefreshCw, WifiOff, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { toggleParams, toggleSidebar, useStore } from '@/state/store.ts';
import { useMatch } from 'react-router';
import { AUTO, loadModel, loadModels, setModel, pickable, setProvider, testKey, testModel, unloadModel, useCurrentProvider, useModels } from '@/state/models.ts';
import { providersQuery } from '@/api/queries.ts';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import ModelConfigDialog, { type ConfigTarget } from '@/components/models/ModelConfig.tsx';
import LlamaLoadDialog, { type LoadTarget } from '@/components/models/LlamaLoadDialog.tsx';
import { useLlamaProgress } from '@/api/llama.ts';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import ModelIcon, { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { isLocal, networkQuery, useOnline } from '@/api/network.ts';
import { useCloudBlock } from '@/state/privacy.ts';

// lockedProviderId: the open conversation's provider; it cannot be changed mid-conversation.
// projectId: the project of this page or chat, whose "local only" switch rules out cloud providers.
// bare: only the controls, for the header of a notebook (components/notebooks/Workspace.tsx), which has its own side
// panels: no bar of its own, no button for the info panel.
export default function TopBar({ lockedProviderId, projectId, bare, children }: { lockedProviderId?: string | null; projectId?: string | null; bare?: boolean; children?: React.ReactNode }) {
  // Only the fields shown here: the stream itself changes every frame and must not re-render the bar.
  const s = useStore(
    useShallow((st) => ({ providerId: st.providerId, model: st.model, showParams: st.narrow ? st.drawer === 'info' : st.showParams, busy: !!st.streaming, test: st.tests[testKey(st.providerId, st.model)] })),
  );
  const [config, setConfig] = useState<ConfigTarget | null>(null);
  const { data: providers = [] } = useQuery(providersQuery);
  const { models, error: modelsError, loading: modelsLoading } = useModels();
  const provider = useCurrentProvider();
  const model = models.find((m) => m.id === s.model);
  const isLlama = provider?.kind === 'llamacpp';
  const progress = useLlamaProgress(isLlama);
  const [loadCfg, setLoadCfg] = useState<LoadTarget | null>(null);
  const chatModels = pickable(models, s.model);
  const { busy, test } = s;
  const locked = providers.find((p) => p.id === lockedProviderId); // a deleted provider does not lock the chat
  const online = useOnline();
  const checked = useQuery(networkQuery).isSuccess; // shown only once the server has really checked
  const cutOff = !online && !!provider && !isLocal(provider); // the chosen provider needs internet that isn't there
  const cloudBlock = useCloudBlock(projectId); // local-only mode or project: cloud providers can't be picked
  // on the Agent tab a collapsed sidebar is gone, rail and all (Sidebar.tsx): its button to open it again is here
  const sidebarGone = !!useMatch('/agent/*') && !useStore((st) => (st.narrow ? st.drawer === 'sidebar' : st.showSidebar));

  const Root = bare ? 'div' : 'header';
  return (
    <Root className={bare ? 'flex min-w-0 items-center gap-2' : 'flex min-h-13 flex-wrap items-center gap-1.5 border-b px-3 py-2 [&_[data-slot=select-trigger]]:h-8'}>
      {sidebarGone && !bare && (
        <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={toggleSidebar} aria-label="Open sidebar" title="Open sidebar (Ctrl+B)">
          <PanelLeftOpen />
        </Button>
      )}
      <Select value={s.providerId} onValueChange={(v) => void setProvider(v)} disabled={busy || !!locked}>
        <SelectTrigger className="w-44" aria-label="Provider" title={locked ? `This chat uses ${locked.name}. Start a new chat to switch providers.` : undefined}>
          {locked && <Lock className="size-3.5 text-muted-foreground" />}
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
      {checked && online && (
        <span role="status" className="flex items-center gap-1.5 px-1.5 text-xs text-muted-foreground" title="Connected to the internet">
          <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden /> Online
        </span>
      )}
      {!online && (
        <span
          role="status"
          className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', cutOff ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground')}
          title={cutOff ? `No internet: ${provider!.name} can't be reached. Switch to a local provider (llama.cpp) or start a new chat with one.` : 'No internet connection. Local models still work.'}
        >
          <WifiOff className="size-3.5" /> Offline
        </span>
      )}
      {/* until the list arrives (a router lists hundreds, slowly) the picked model is not among the items, which shows a blank: the placeholder says it instead */}
      <Select value={chatModels.length ? s.model : ''} onValueChange={setModel} disabled={busy || !chatModels.length}>
        <SelectTrigger className={bare ? 'w-56' : 'max-w-md min-w-48 flex-1'} aria-label="Model">
          <SelectValue placeholder={modelsLoading ? (s.model && s.model !== AUTO ? `${s.model} (loading the list…)` : 'Loading models…') : modelsError ? 'Could not load models' : 'No models'} />
        </SelectTrigger>
        <SelectContent className="max-h-[min(20rem,var(--radix-select-content-available-height))]">
          <SelectItem value={AUTO} className="py-1 text-[0.8125rem]">
            <Sparkles className="size-3.5 text-primary" />
            Auto
            <span className="text-xs text-muted-foreground">picks a model</span>
          </SelectItem>
          {chatModels.map((m) => (
            <SelectItem key={m.id} value={m.id} className="py-1 text-[0.8125rem]">
              <span className={`size-2 rounded-full ${m.loaded.length ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`} />
              <ModelIcon model={m.id} icon={m.icon} className="size-3.5" />
              {m.starred && <Star className="size-3.5 fill-amber-400 text-amber-400" aria-label="Starred" />}
              {m.name ?? m.id}
              {(m.params || m.quant) && <span className="text-xs text-muted-foreground">{[m.params, m.quant].filter(Boolean).join(' · ')}</span>}
              {m.vision && <Eye className="size-3.5 text-emerald-600" />}
              <ModelErrorBadge error={m.error} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="ghost" size="icon-sm" onClick={() => void loadModels()} aria-label="Reload model list" title="Reload model list">
        <RefreshCw className={modelsLoading ? 'animate-spin' : undefined} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!s.model || s.model === AUTO || test?.status === 'busy'}
        onClick={async () => {
          const r = await testModel(s.model);
          if (r.status === 'ok') toast.success(`${s.model} works · ${(r.ms / 1000).toFixed(1)}s`);
          else if (r.status === 'error') toast.error(`${s.model}: ${r.error}`);
        }}
        aria-label="Test whether the model works"
        title={test?.status === 'error' ? `Last test failed: ${test.error}` : 'Test whether the model works'}
      >
        {test?.status === 'busy' ? (
          <Spinner kind="busy" />
        ) : test?.status === 'ok' ? (
          <CheckCircle2 className="text-emerald-600" />
        ) : test?.status === 'error' ? (
          <XCircle className="text-destructive" />
        ) : (
          <FlaskConical />
        )}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!s.model}
        onClick={() =>
          setConfig(
            s.model === AUTO
              ? { providerId: '*', model: '*', title: 'Defaults for all models', llama: true }
              : { providerId: s.providerId, model: s.model, title: `Settings: ${model?.name ?? s.model}`, llama: isLlama },
          )
        }
        aria-label="Model settings (system prompt, parameters)"
        title={s.model === AUTO ? "Auto uses the picked model's settings; these are the defaults for all models" : 'Model settings (system prompt, parameters)'}
      >
        <SlidersHorizontal />
      </Button>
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
            <Button variant="outline" size="sm" onClick={() => void unloadModel(model.id)} disabled={busy}>
              Unload
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void loadModel({ model: model.id })} disabled={model.state === 'loading'}>
              Load
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setLoadCfg({ model: model.id, title: `Load settings: ${model.id}`, maxContext: model.maxContext })}
            aria-label="Model load settings (context, GPU, KV cache…)"
            title="Model load settings (context, GPU, KV cache…)"
          >
            <Cpu />
          </Button>
        </>
      )}
      {modelsError && <span className="truncate text-xs text-destructive">{modelsError}</span>}
      {children}
      {!bare && (
        <Button variant="ghost" size="icon-sm" className="ml-auto" onClick={toggleParams} aria-label={s.showParams ? "Hide info panel" : "Show info panel"} title={s.showParams ? "Hide info panel" : "Show info panel"}>
          {s.showParams ? <PanelRightClose /> : <PanelRightOpen />}
        </Button>
      )}
      <ModelConfigDialog target={config} onClose={() => setConfig(null)} />
      <LlamaLoadDialog target={loadCfg} onClose={() => setLoadCfg(null)} />
    </Root>
  );
}
