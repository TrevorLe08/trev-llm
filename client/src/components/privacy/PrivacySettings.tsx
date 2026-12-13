import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Cloud, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { authQuery, privacyQuery, providersQuery, queryClient } from '@/api/queries.ts';
import { setShareWithCloud, setSkipCloudFileConfirm, showError, useStore } from '@/state/store.ts';
import { lockApp } from '@/state/privacy.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

const Row = ({ id, title, help, children }: { id: string; title: string; help: ReactNode; children: ReactNode }) => (
  <div className="flex items-start justify-between gap-4 py-4">
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{title}</Label>
      <p className="text-xs text-muted-foreground">{help}</p>
    </div>
    {children}
  </div>
);

export function PrivacySettings() {
  const localOnly = useQuery(privacyQuery).data?.localOnly ?? false;
  const shareWithCloud = useStore((s) => s.shareWithCloud);
  const skipCloudFileConfirm = useStore((s) => s.skipCloudFileConfirm);
  const { data: providers = [] } = useQuery(providersQuery);

  const setLocalOnly = async (on: boolean) => {
    try {
      queryClient.setQueryData(privacyQuery.queryKey, await api<{ localOnly: boolean }>('/settings/privacy', 'PUT', { localOnly: on }));
    } catch (e) {
      showError((e as Error).message);
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <div className="divide-y rounded-lg border bg-card px-4 shadow-xs">
          <Row
            id="privacy-local-only"
            title="Local only mode"
            help="Nothing is sent to cloud providers: only models on this computer answer. The server refuses cloud requests while this is on."
          >
            <Switch id="privacy-local-only" checked={localOnly} onCheckedChange={(v) => void setLocalOnly(v)} />
          </Row>
          <Row
            id="privacy-share"
            title="Share profile with cloud models"
            help="Off: your name and bio go to local models only. Tone, emoji and format choices and the system prompt are always sent."
          >
            <Switch id="privacy-share" checked={shareWithCloud} onCheckedChange={setShareWithCloud} />
          </Row>
          <Row
            id="privacy-ask-files"
            title="Ask before sending files to cloud"
            help="Shows a confirmation before attached files, images, Trev files, or notebook sources are sent to a cloud provider."
          >
            <Switch id="privacy-ask-files" checked={!skipCloudFileConfirm} onCheckedChange={(v) => setSkipCloudFileConfirm(!v)} />
          </Row>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">Where your providers run</h2>
        <ul className="divide-y rounded-lg border bg-card shadow-xs">
          {providers.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              {p.location === 'local' ? (
                <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-500" />
              ) : (
                <Cloud className="size-4 text-amber-600 dark:text-amber-400" />
              )}
              <span className="flex-1">{p.name}</span>
              <span className="text-xs text-muted-foreground">{p.location === 'local' ? 'Local · stays on this computer' : 'Cloud · sent over the internet'}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Wrong? Change "Where it runs" on the{' '}
          <Link to="/settings/providers" className="underline">
            Providers
          </Link>{' '}
          tab.
        </p>
      </section>

      <AppLock />
    </div>
  );
}

// Optional password: without it, other programs on this computer can use the app's API too.
function AppLock() {
  const enabled = useQuery(authQuery).data?.enabled ?? false;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const mismatch = !!again && next !== again;

  const save = async (value: string | null) => {
    try {
      await api('/auth/password', 'PUT', { current, next: value });
      toast.success(value === null ? 'App lock removed' : enabled ? 'Password changed' : 'App lock is on');
      setCurrent('');
      setNext('');
      setAgain('');
      await queryClient.invalidateQueries({ queryKey: authQuery.queryKey });
    } catch (e) {
      showError((e as Error).message);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
      <div className="flex items-start gap-3">
        <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="flex-1 space-y-1">
          <h2 className="text-sm font-medium">App lock {enabled ? '· on' : '· off'}</h2>
          <p className="text-xs text-muted-foreground">
            With a password, the app (and its API) opens only after unlocking, so other people and programs on this computer can't read your chats. Restarting the server locks it
            again. It does not encrypt the data on disk: turn on Windows device encryption (BitLocker) for that. Forgot it? Run <code>pnpm --dir server reset-lock</code>.
          </p>
        </div>
        {enabled && (
          <Button variant="outline" size="sm" onClick={() => void lockApp()}>
            <Lock /> Lock now
          </Button>
        )}
      </div>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (next.length >= 6 && !mismatch) void save(next);
        }}
      >
        {enabled && (
          <div className="grid gap-1.5">
            <Label htmlFor="lock-current">Current password</Label>
            <Input id="lock-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="lock-next">{enabled ? 'New password' : 'Password'}</Label>
          <Input id="lock-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 6 characters" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="lock-again">Repeat it</Label>
          <Input id="lock-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={mismatch} />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <Button type="submit" size="sm" disabled={next.length < 6 || next !== again || (enabled && !current)}>
            {enabled ? 'Change password' : 'Turn on app lock'}
          </Button>
          {enabled && (
            <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={!current} onClick={() => void save(null)}>
              Remove app lock
            </Button>
          )}
          {mismatch && <span className="text-xs text-destructive">The two passwords differ</span>}
        </div>
      </form>
    </section>
  );
}
