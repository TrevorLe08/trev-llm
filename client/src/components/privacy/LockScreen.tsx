import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useRevalidator } from 'react-router';
import { Lock } from 'lucide-react';
import { unlockApp } from '@/state/privacy.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Shown instead of the whole app while it is locked (Settings → Privacy → App lock).
export default function LockScreen() {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const revalidator = useRevalidator();

  return (
    <div className="flex h-full flex-1 items-center justify-center p-6">
      <form
        className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-8 text-center shadow-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await unlockApp(password);
            revalidator.revalidate(); // re-run page loaders that failed while locked
          } catch (err) {
            setError((err as Error).message);
            setPassword('');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Lock className="mx-auto size-8 text-primary" />
        <h1 className="text-xl font-semibold">Trev LLM is locked</h1>
        <Input type="password" autoFocus autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password" />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={!password || busy}>
          {busy && <Spinner kind="busy" />} Unlock
        </Button>
        <p className="text-xs text-muted-foreground">
          Forgot it? Run <code>pnpm --dir server reset-lock</code>
        </p>
      </form>
    </div>
  );
}
