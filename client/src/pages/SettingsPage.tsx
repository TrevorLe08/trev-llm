import { Moon, Sun } from 'lucide-react';
import { Navigate, NavLink, useParams } from 'react-router';
import { setTheme, useStore } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { ToolPermissions } from '@/components/skills/ToolPermissions.tsx';
import { ProfileSettings } from '@/components/profile/Profile.tsx';
import { PersonalizationSettings } from '@/components/profile/Personalization.tsx';
import { AppearanceSettings } from '@/components/profile/Appearance.tsx';
import { StorageSettings } from '@/components/profile/StorageSettings.tsx';
import { PrivacySettings } from '@/components/privacy/PrivacySettings.tsx';
import { ProvidersSettings } from '@/components/models/ProvidersSettings.tsx';
import { cn } from '@/lib/utils';
import { APP_VERSION } from '@/lib/version.ts';

const TABS = [
  ['providers', 'Providers'],
  ['permissions', 'Tool permissions'],
  ['privacy', 'Privacy'],
  ['profile', 'Profile'],
  ['personalization', 'Personalization'],
  ['appearance', 'Appearance'],
  ['storage', 'Storage'],
] as const;

export default function SettingsPage() {
  const dark = useStore((s) => s.dark);
  const { tab } = useParams();
  if (!TABS.some(([id]) => id === tab)) return <Navigate to="/settings/providers" replace />;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Settings</h1>
            <p className="text-sm text-muted-foreground">Model connections, tool permissions, appearance and where your data is kept. Version: {APP_VERSION}</p>
          </div>
          <Button variant="outline" className="shrink-0" onClick={() => setTheme(dark ? 'light' : 'dark')}>
            {dark ? <Sun /> : <Moon />} {dark ? 'Light mode' : 'Dark mode'}
          </Button>
        </div>
        <div role="tablist" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
          {TABS.map(([id, label]) => (
            <NavLink
              key={id}
              to={`/settings/${id}`}
              role="tab"
              aria-selected={tab === id}
              className={cn('rounded-md px-3 py-1.5 text-sm whitespace-nowrap font-medium text-muted-foreground transition-colors', tab === id && 'bg-background text-foreground shadow-sm')}
            >
              {label}
            </NavLink>
          ))}
        </div>
        {tab === 'permissions' && <ToolPermissions />}
        {tab === 'privacy' && <PrivacySettings />}
        {tab === 'profile' && <ProfileSettings />}
        {tab === 'personalization' && <PersonalizationSettings />}
        {tab === 'appearance' && <AppearanceSettings />}
        {tab === 'storage' && <StorageSettings />}
        {tab === 'providers' && <ProvidersSettings />}
      </div>
    </div>
  );
}
