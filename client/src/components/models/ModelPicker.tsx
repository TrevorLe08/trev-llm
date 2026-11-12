import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cloud, Link2, List, RefreshCw } from 'lucide-react';
import { api } from '@/api/client.ts';
import { privacyQuery, providersQuery } from '@/api/queries.ts';
import { ProviderIcon } from '@/components/models/ModelIcon.tsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Provider } from '@/types.ts';

// What the Embedding, Image and Voice tabs pick: a provider's model, or a model at an endpoint typed there (its address, its
// own key, and whether it speaks OpenAI's API or Google's), for a key 9Router does not hold (server models/endpoint.ts).
export interface Custom {
  api: 'openai' | 'gemini' | 'heygen'; // heygen: voices only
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
const OTHER = '\u0000other'; // the "type a name" entry of the model list
const API_NAMES = { openai: 'OpenAI-compatible', gemini: 'Google SDK', heygen: 'HeyGen (voices)' } as const;
const BASE_URLS: Partial<Record<Custom['api'], string>> = { gemini: 'https://generativelanguage.googleapis.com', heygen: 'https://api.heygen.com' };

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

// Every provider; the cloud ones cannot be picked in local-only mode.
export function ProviderSelect({ value, label, onChange, custom }: { value: string; label: string; onChange: (id: string) => void; custom?: boolean }) {
  const { data: providers = [] } = useQuery(providersQuery);
  const { data: privacy } = useQuery(privacyQuery);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-48" aria-label={label}>
        <SelectValue placeholder="Provider" />
      </SelectTrigger>
      <SelectContent>
        {providers.map((p) => (
          <SelectItem key={p.id} value={p.id} disabled={privacy?.localOnly && p.location === 'cloud'}>
            <ProviderIcon provider={p} className="size-4" />
            {p.name}
            {p.location === 'cloud' && <Cloud className="size-3.5 text-muted-foreground" aria-label="Cloud" />}
          </SelectItem>
        ))}
        {/* a model at an address typed on the tab (ModelPicker), with a key of its own */}
        {custom && (
          <SelectItem value="custom">
            <Link2 className="size-4" /> Custom endpoint…
          </SelectItem>
        )}
      </SelectContent>
    </Select>
  );
}

// The provider (or "Custom endpoint…"), the endpoint's fields when it is one, then the model from its list or typed.
export default function ModelPicker({ tab, value, onChange, label }: { tab: 'embedding' | 'image' | 'voice'; value: ModelChoice; onChange: (c: ModelChoice) => void; label: string }) {
  const { data: providers = [] } = useQuery(providersQuery);
  const [typing, setTyping] = useState(false);
  // a typed endpoint is listed when asked (not at every key typed in its address)
  const [listed, setListed] = useState<Custom | null>(value.custom && validUrl(value.custom.baseUrl) ? value.custom : null);
  const custom = value.providerId === CUSTOM;
  const target = custom ? listed : null;
  const { data: models = [], error, isFetching, refetch } = useQuery({
    queryKey: [`${tab}-models`, value.providerId, target?.api, target?.baseUrl, target?.apiKey],
    queryFn: () => api<string[]>(`/settings/${tab}/models`, 'POST', { providerId: value.providerId, custom: target ?? undefined }),
    enabled: !!value.providerId && (!custom || !!target),
    staleTime: 60_000,
    retry: false,
  });
  const free = typing || (!isFetching && !models.length) || (!!value.model && !isFetching && !models.includes(value.model));
  const setCustom = (c: Partial<Custom>) => onChange({ ...value, custom: { ...(value.custom ?? { api: 'openai', baseUrl: '', apiKey: '' }), ...c } });
  const list = () => {
    if (!value.custom || !validUrl(value.custom.baseUrl)) return;
    if (JSON.stringify(listed) === JSON.stringify(value.custom)) void refetch();
    else setListed(value.custom);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <ProviderSelect
          value={value.providerId}
          label={`${label} provider`}
          custom
          onChange={(v) => {
            setTyping(false);
            onChange(v === CUSTOM ? { providerId: CUSTOM, model: '', custom: value.custom ?? { api: 'openai', baseUrl: '', apiKey: '' } } : { providerId: v, model: '' });
          }}
        />
        {free ? (
          <>
            <Input className="w-80" placeholder="Model name" value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })} aria-label={`${label} model`} autoFocus={typing} />
            {models.length > 0 && (
              <Button variant="ghost" size="icon" title="Pick from the list" aria-label="Pick from the list" onClick={() => (setTyping(false), onChange({ ...value, model: '' }))}>
                <List />
              </Button>
            )}
          </>
        ) : (
          <Select
            value={value.model}
            disabled={!value.providerId || isFetching}
            onValueChange={(v) => {
              if (v === OTHER) {
                setTyping(true);
                onChange({ ...value, model: '' });
              } else onChange({ ...value, model: v });
            }}
          >
            <SelectTrigger className="w-80" aria-label={`${label} model`}>
              {isFetching ? <span className="text-muted-foreground">Loading models…</span> : <SelectValue placeholder="Model" />}
            </SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m} value={m}>
                  {m === 'edge-tts' ? 'edge-tts (free)' : m}
                </SelectItem>
              ))}
              <SelectItem value={OTHER} className="text-muted-foreground">
                Another model (type its name)…
              </SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      {custom && (
        <div className="max-w-3xl space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={value.custom?.api ?? 'openai'} onValueChange={(v) => {
                const api = v as Custom['api'];
                setCustom({ api, ...(BASE_URLS[api] && (api === 'heygen' || !value.custom?.baseUrl.trim() || Object.values(BASE_URLS).includes(value.custom.baseUrl.trim())) && { baseUrl: BASE_URLS[api] }) });
              }}>
              <SelectTrigger className="w-52" aria-label="API">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(API_NAMES) as Custom['api'][]).filter((k) => k !== 'heygen' || tab === 'voice').map((k) => (
                  <SelectItem key={k} value={k}>
                    {API_NAMES[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              className="min-w-0 flex-1"
              value={value.custom?.baseUrl ?? ''}
              onChange={(e) => setCustom({ baseUrl: e.target.value })}
              onBlur={list}
              placeholder={BASE_URLS[value.custom?.api ?? 'openai'] ?? 'http://localhost:20128/v1'}
              aria-label="Base URL"
              spellCheck={false}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-0 flex-1"
              type="password"
              autoComplete="off"
              value={value.custom?.apiKey ?? ''}
              onChange={(e) => setCustom({ apiKey: e.target.value })}
              onBlur={list}
              placeholder={value.custom?.hasKey ? 'Saved (type to replace it)' : 'API key'}
              aria-label="API key"
            />
            <Button variant="outline" disabled={!validUrl(value.custom?.baseUrl ?? '') || isFetching} onClick={list}>
              <RefreshCw /> List models
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {value.custom?.api === 'heygen'
              ? 'HeyGen reads aloud with its own voices, with a key from platform.heygen.com/api-keys. heygen-voice-1-turbo-free costs nothing (HeyGen says until 30 Nov 2026) and reads only its public voices; the other two models use API credits.'
              : value.custom?.api === 'gemini'
              ? "Google's own API (models, embeddings, pictures and voices), with a key from Google AI Studio."
              : 'Any server with the OpenAI API: 9Router with a key of its own, OpenAI, or one on this computer.'}{' '}
            The key stays on this computer and is never shown again. Anthropic has no embedding, picture or voice API.
          </p>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
    </div>
  );
}
