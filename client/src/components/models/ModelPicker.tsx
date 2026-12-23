import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Cloud, Link2, List, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { modelsQuery, privacyQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { guard } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import ModelDropdown from '@/components/models/ModelDropdown.tsx';
import { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { buildModelOptions } from '@/lib/model-options.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Provider } from '@/types.ts';

// What the Embedding, Image, Voice and Title tabs pick: a provider's model, or one at a sub provider (an endpoint saved with its
// own key and kind of API, for a key 9Router does not hold: server models/endpoint.ts). A choice of a sub provider carries
// its fields (custom) as the server sends them back, without the key.
export interface Custom {
  api: 'openai' | 'gemini' | 'heygen' | DecideApi; // heygen: voices only; the decision ones: the Decision tab only
  baseUrl: string;
  apiKey: string; // '' when saving: keep the saved one
  hasKey?: boolean; // the saved one has a key (the server never sends it back)
}
export interface ModelChoice {
  providerId: string;
  model: string;
  custom?: Custom;
}
export const CUSTOM = 'custom';
type DecideApi = 'systemone' | 'ollama-decide' | 'openai-decisions' | 'google-decisions';
const API_NAMES: Record<Custom['api'], string> = {
  openai: 'OpenAI-compatible',
  gemini: 'Google SDK',
  heygen: 'HeyGen (voices)',
  systemone: 'System One (TypeSafe, OpenRouter, 9Router…)',
  'ollama-decide': 'Ollama (System One)',
  'openai-decisions': 'Decisions, OpenAI style (Vercel, OpenAI)',
  'google-decisions': 'Google Decisions (Gemini API)',
};
const BASE_URLS: Partial<Record<Custom['api'], string>> = {
  gemini: 'https://generativelanguage.googleapis.com',
  heygen: 'https://api.heygen.com',
  systemone: 'https://api.typesafe.ai/v1',
  'ollama-decide': 'http://localhost:11434/v1',
  'openai-decisions': 'https://ai-gateway.vercel.sh/v1',
  'google-decisions': 'https://generativelanguage.googleapis.com/v1beta',
};
const DECIDE: Custom['api'][] = ['systemone', 'ollama-decide', 'openai-decisions', 'google-decisions'];
// The APIs a tab may use a sub provider of (server models/endpoint.ts apiFitsTab): the decision ones and HeyGen each have their one tab.
const fitsTab = (a: Custom['api'], tab: PickerTab) => (a === 'heygen' ? tab === 'voice' : DECIDE.includes(a) ? tab === 'decision' : tab !== 'decision' || a === 'openai');
// what the dialog offers on a tab: the Decision tab only its own APIs (an OpenAI-compatible router there: add it as System One)
const apisFor = (tab: PickerTab) => (Object.keys(API_NAMES) as Custom['api'][]).filter((a) => fitsTab(a, tab) && (tab !== 'decision' || a !== 'openai'));
const API_NOTES: Partial<Record<Custom['api'], string>> = {
  heygen: 'HeyGen reads aloud with its own voices (Voice tab only), with a key from platform.heygen.com/api-keys. heygen-voice-1-turbo-free costs nothing (HeyGen says until 30 Nov 2026).',
  gemini: "Google's own API (models, embeddings, pictures and voices), with a key from Google AI Studio.",
  systemone:
    'POST {address}/systemone with state and questions: TypeSafe (api.typesafe.ai/v1), OpenRouter (openrouter.ai/api/v1), 9Router (localhost:20128/v1), Vercel (ai-gateway.vercel.sh/typesafe/v1), DigitalOcean (inference.do-ai.run/v1). An address ending in /systemone or /decisions is used as it is.',
  'ollama-decide': 'Decision models pulled into Ollama on this computer (no key), or ollama.com/v1 with a key. Nothing leaves this computer with a local address.',
  'openai-decisions': 'POST {address}/decisions with input and a list of questions: Vercel AI Gateway (ai-gateway.vercel.sh/v1) or OpenAI.',
  'google-decisions': "Google's own decision models (gemini-decision-1, gemini-decision-2), with a key from Google AI Studio.",
};

const isLocal = (u: string) => {
  try {
    return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.+\.localhost)$/.test(new URL(u).hostname);
  } catch {
    return false;
  }
};
// The name and place of what a choice sends to, for the notes and the cloud question.
export function choiceTarget(c: ModelChoice | null | undefined, providers: Provider[]) {
  if (!c?.providerId) return null;
  if (c.custom) {
    let host = c.custom.baseUrl;
    try {
      host = new URL(c.custom.baseUrl).host;
    } catch {
      // not an address yet
    }
    return { name: host, location: isLocal(c.custom.baseUrl) ? 'local' : 'cloud', kind: c.custom.api } as const;
  }
  const p = providers.find((x) => x.id === c.providerId);
  return p ? { name: p.name, location: p.location, kind: p.kind } : null;
}
// Whether `a` (being edited) would change what is saved as `b`: a typed key always does.
export const changedFrom = (a: ModelChoice, b: ModelChoice | null | undefined) =>
  !!a.model.trim() &&
  (a.providerId !== b?.providerId || a.model.trim() !== b?.model || !!a.custom?.apiKey || (!!a.custom && (a.custom.api !== b?.custom?.api || a.custom.baseUrl.trim() !== b?.custom?.baseUrl)));
const validUrl = (u: string) => /^https?:\/\/[^/\s]+/.test(u.trim());

// A sub provider: an endpoint saved once with its key (server models/endpoint.ts), picked on any of those tabs.
export interface SubProvider extends Custom {
  id: string; // without the EP prefix
  name: string;
}
export const EP = 'ep-';
export const subProvidersQuery = queryOptions({ queryKey: ['sub-providers'], queryFn: () => api<SubProvider[]>('/settings/endpoints') });
const ADD = '\u0000add'; // the "Add a sub provider" entry of the provider list
// a sub provider as a choice: its fields go along, so the notes can say where it sends (the key stays on the server)
const subChoice = (e: SubProvider): ModelChoice => ({ providerId: EP + e.id, model: '', custom: { api: e.api, baseUrl: e.baseUrl, apiKey: '', hasKey: e.hasKey } });

export type PickerTab = 'embedding' | 'image' | 'video' | 'voice' | 'ocr' | 'title' | 'decision' | 'agent';

// Every provider; the cloud ones cannot be picked in local-only mode. With `tab`: the sub providers too, and a way to add one.
export function ProviderSelect({ value, label, onChange, tab }: { value: string; label: string; onChange: (id: string) => void; tab?: PickerTab }) {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: privacy } = useQuery(privacyQuery);
  const { data: subs = [] } = useQuery({ ...subProvidersQuery, enabled: !!tab });
  // stable-diffusion.cpp only makes pictures and videos
  const list = providers.filter((p) => p.kind !== 'sdcpp' || tab === 'image' || tab === 'video');
  const shown = subs.filter((e) => !tab || fitsTab(e.api, tab));
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-52" aria-label={label}>
        <SelectValue placeholder="Provider" />
      </SelectTrigger>
      <SelectContent>
        {list.map((p) => (
          <SelectItem key={p.id} value={p.id} disabled={privacy?.localOnly && p.location === 'cloud'}>
            <ProviderIcon provider={p} className="size-4" />
            {p.name}
            {p.location === 'cloud' && <Cloud className="size-3.5 text-muted-foreground" aria-label="Cloud" />}
          </SelectItem>
        ))}
        {tab && (
          <SelectGroup>
            <SelectLabel>Sub providers</SelectLabel>
            {shown.map((e) => (
              <SelectItem key={e.id} value={EP + e.id} disabled={privacy?.localOnly && !isLocal(e.baseUrl)}>
                <Link2 className="size-4" />
                {e.name}
                {!isLocal(e.baseUrl) && <Cloud className="size-3.5 text-muted-foreground" aria-label="Cloud" />}
              </SelectItem>
            ))}
            <SelectItem value={ADD} className="text-muted-foreground">
              <Plus className="size-4" /> Add a sub provider…
            </SelectItem>
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}

// Adds or edits a sub provider: its name, the API it speaks, its address and key (left blank: the saved key stays).
function SubProviderDialog({ tab, editing, onClose, onSaved }: { tab: PickerTab; editing: SubProvider | null; onClose: () => void; onSaved: (e: SubProvider) => void }) {
  const [f, setF] = useState<Omit<SubProvider, 'id'>>(editing ?? { name: '', api: apisFor(tab)[0], baseUrl: BASE_URLS[apisFor(tab)[0]] ?? '', apiKey: '' });
  const set = (c: Partial<SubProvider>) => setF((v) => ({ ...v, ...c }));
  const [busy, setBusy] = useState(false);
  const save = () =>
    guard(async () => {
      setBusy(true);
      try {
        const body = { ...f, name: f.name.trim() || hostOf(f.baseUrl), baseUrl: f.baseUrl.trim() };
        const r = await api<{ id: string; list: SubProvider[] }>(editing ? `/settings/endpoints/${EP}${editing.id}` : '/settings/endpoints', editing ? 'PUT' : 'POST', body);
        queryClient.setQueryData(subProvidersQuery.queryKey, r.list);
        void queryClient.invalidateQueries({ queryKey: [`${tab}-models`, r.id] });
        onSaved(r.list.find((e) => EP + e.id === r.id)!);
      } finally {
        setBusy(false);
      }
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : 'Add a sub provider'}</DialogTitle>
          <DialogDescription>An address and key saved once, to pick on the Embedding, Image, Voice, Title, Decision and Agent tabs without typing the key again.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name (e.g. Google AI Studio)" aria-label="Name" maxLength={60} />
          <Select
            value={f.api}
            onValueChange={(v) => {
              const a = v as Custom['api'];
              set({ api: a, ...(BASE_URLS[a] && (a === 'heygen' || !f.baseUrl.trim() || Object.values(BASE_URLS).includes(f.baseUrl.trim())) && { baseUrl: BASE_URLS[a] }) });
            }}
          >
            <SelectTrigger className="w-full" aria-label="API">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {apisFor(tab).map((k) => (
                <SelectItem key={k} value={k}>
                  {API_NAMES[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input value={f.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder={BASE_URLS[f.api] ?? 'http://localhost:20128/v1'} aria-label="Base URL" spellCheck={false} />
          <Input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => set({ apiKey: e.target.value })} placeholder={editing?.hasKey ? 'Saved (type to replace it)' : 'API key'} aria-label="API key" />
          <p className="text-xs text-muted-foreground">
            {API_NOTES[f.api] ?? 'Any server with the OpenAI API: 9Router with a key of its own, OpenAI, or one on this computer.'}{' '}
            The key stays on this computer and is never shown again.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!validUrl(f.baseUrl) || busy} onClick={() => void save()}>
            {editing ? 'Save' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
const hostOf = (u: string) => {
  try {
    return new URL(u.trim()).host;
  } catch {
    return u.trim();
  }
};

// The provider or sub provider, then the model from its list or typed. A sub provider can be edited or removed here.
export default function ModelPicker({
  tab,
  value,
  onChange,
  label,
  sameModel,
  browse,
}: {
  tab: PickerTab;
  value: ModelChoice;
  onChange: (c: ModelChoice) => void;
  label: string;
  sameModel?: { selected: boolean; onPick: () => void };
  browse?: boolean; // the provider only: a table lists its models (RoleModels)
}) {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: subs = [] } = useQuery(subProvidersQuery);
  const [typing, setTyping] = useState(false);
  const [dialog, setDialog] = useState<{ editing: SubProvider | null } | null>(null);
  const sub = value.providerId.startsWith(EP) ? subs.find((e) => EP + e.id === value.providerId) : undefined;
  const provider = !value.providerId.startsWith(EP) && value.providerId !== CUSTOM ? providers.find((p) => p.id === value.providerId) : undefined;
  const { data: models = [], error, isFetching } = useQuery({
    queryKey: [`${tab}-models`, value.providerId],
    queryFn: () => api<string[]>(`/settings/${tab}/models`, 'POST', { providerId: value.providerId }),
    enabled: !browse && !!value.providerId && value.providerId !== CUSTOM,
    staleTime: 60_000,
    retry: false,
  });
  // llama.cpp models are never fetched here automatically because /providers/:id/models can start llama-server.
  const { data: meta } = useQuery({
    ...modelsQuery(value.providerId),
    enabled: !browse && !!provider && provider.kind !== 'llamacpp',
    retry: false,
  });
  const infoList = meta ?? (provider ? queryClient.getQueryData(modelsQuery(value.providerId).queryKey) : undefined) ?? [];
  const options = buildModelOptions(models, infoList, { filterHidden: tab === 'agent' || tab === 'title' || tab === 'ocr', keep: value.model });
  const free = typing || (!!value.providerId && !isFetching && !models.length);
  const remove = (e: SubProvider) =>
    guard(async () => {
      if ((await ask({ title: `Remove ${e.name}?`, description: 'Its address and key are forgotten. A tab that uses it must pick another model first.', confirm: 'Remove' })) === null) return;
      queryClient.setQueryData(subProvidersQuery.queryKey, (await api<{ list: SubProvider[] }>(`/settings/endpoints/${EP}${e.id}`, 'DELETE')).list);
      onChange({ providerId: '', model: '' });
    });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <ProviderSelect
          value={value.providerId}
          label={`${label} provider`}
          tab={tab}
          onChange={(v) => {
            if (v === ADD) return setDialog({ editing: null });
            setTyping(false);
            const e = subs.find((x) => EP + x.id === v);
            onChange(e ? subChoice(e) : { providerId: v, model: '' });
          }}
        />
        {browse ? null : free ? (
          <>
            <Input className="w-80" placeholder="Model name" value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })} aria-label={`${label} model`} autoFocus={typing} />
            {models.length > 0 && (
              <Button variant="ghost" size="icon" title="Pick from the list" aria-label="Pick from the list" onClick={() => (setTyping(false), onChange({ ...value, model: '' }))}>
                <List />
              </Button>
            )}
          </>
        ) : (
          <ModelDropdown
            variant="field"
            options={options}
            value={value.model}
            onChange={(m) => onChange({ ...value, model: m })}
            disabled={!value.providerId || isFetching}
            loading={isFetching}
            error={error ? (error as Error).message : null}
            placeholder="Model"
            ariaLabel={`${label} model`}
            special={
              sameModel
                ? {
                    value: '',
                    label: 'Same model',
                    description: 'uses the chat model',
                    icon: <Sparkles className="size-4 shrink-0 text-primary" />,
                    selected: sameModel.selected,
                    onPick: sameModel.onPick,
                  }
                : undefined
            }
            allowCustom
            onTypeCustom={() => {
              setTyping(true);
              onChange({ ...value, model: '' });
            }}
          />
        )}
      </div>
      {sub && (
        <div className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <Link2 className="size-4" />
          <span>
            {sub.name}
            {hostOf(sub.baseUrl) !== sub.name && ` · ${hostOf(sub.baseUrl)}`} · {API_NAMES[sub.api]}
            {!sub.hasKey && ' · no key'}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setDialog({ editing: sub })}>
            <Pencil /> Edit
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void remove(sub)}>
            <Trash2 /> Remove
          </Button>
        </div>
      )}
      {error && !browse && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {dialog && (
        <SubProviderDialog
          tab={tab}
          editing={dialog.editing}
          onClose={() => setDialog(null)}
          onSaved={(e) => {
            setDialog(null);
            if (EP + e.id !== value.providerId) onChange(subChoice(e));
          }}
        />
      )}
    </div>
  );
}
