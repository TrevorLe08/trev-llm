import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { commandChecksQuery, setCommandChecks, setToolLoading, toolLoadingQuery } from '@/api/approval.ts';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import { queryClient, skillsQuery, toolAllowQuery } from '@/api/queries.ts';
import type { Skill, SkillScope } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { SettingGroup, SettingRow } from '@/components/layout/SettingGroup.tsx';
import { APPROVAL_MODES } from '@/lib/approval.ts';
import { cn } from '@/lib/utils';
import { ask } from '@/components/layout/AskDialog.tsx';

const refreshSkills = () => queryClient.invalidateQueries({ queryKey: skillsQuery.queryKey });

export const skillAllowedIn = (s: Pick<Skill, 'enabled' | 'scope'>, isAgent: boolean) =>
  s.enabled && (s.scope === 'both' || s.scope === (isAgent ? 'agent' : 'chat'));

export async function toggleSkill(s: Skill, enabled: boolean) {
  await api('/skills/enabled', 'PUT', { dir: s.dir, enabled }).catch((e: Error) => showError(e.message));
  void refreshSkills();
}

export async function updateSkillSettings(s: Skill, patch: { scope?: SkillScope | null; manual?: boolean | null }) {
  await api('/skills/settings', 'PUT', { dir: s.dir, ...patch }).catch((e: Error) => showError(e.message));
  void refreshSkills();
}

// Resolves true only when the skill was actually deleted.
export async function removeSkill(s: Skill) {
  if ((await ask({ title: `Delete skill "${s.name}"?`, description: 'The skill folder will be removed from the app.', confirm: 'Delete', destructive: true })) === null) return false;
  const ok = await api('/skills', 'DELETE', { dir: s.dir }).then(
    () => true,
    (e: Error) => (showError(e.message), false),
  );
  void refreshSkills();
  return ok;
}

export function ToolPermissions() {
  const { data: keys = null, refetch } = useQuery(toolAllowQuery);
  const load = () => void refetch();
  const { data: checks } = useQuery(commandChecksQuery);
  const { data: loading } = useQuery(toolLoadingQuery);
  return (
    <div className="space-y-6">
      <SettingGroup title="Agent approval modes, picked in the chat box">
        {APPROVAL_MODES.map((m) => (
          <SettingRow key={m.id} title={<span className={cn(m.danger && 'text-destructive')}>{m.title}</span>} help={m.detail} />
        ))}
      </SettingGroup>
      <SettingGroup title="Agent commands">
        <SettingRow title="Run low-risk commands without asking" help="With “Ask only for commands”: commands that only look, and the project's own tests, build and dev server, run by themselves. Built-in rules decide at once.">
          <Switch checked={checks?.autoSafe ?? false} disabled={!checks} onCheckedChange={(on) => void setCommandChecks({ autoSafe: on })} aria-label="Run low-risk commands without asking" />
        </SettingRow>
        <SettingRow
          title="Ask the Decision model about unclear commands"
          help={
            <>
              For what the rules cannot tell. Slower: up to 3 seconds for each command. Needs a model in{' '}
              <Link to="/models?tab=decision" className="text-primary underline-offset-4 hover:underline">
                Roles → Decision
              </Link>
              .
            </>
          }
        >
          <Switch checked={checks?.askModel ?? false} disabled={!checks} onCheckedChange={(on) => void setCommandChecks({ askModel: on })} aria-label="Ask the Decision model about unclear commands" />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Tool loading">
        <SettingRow title="Load tools when needed" help="Large tools (Studio, notebook writing, files, pictures) go to the AI as a name and one line; it reads their arguments when it needs one. Uses fewer tokens. Turn it off if a small local model gets confused.">
          <Switch checked={loading?.lazy ?? false} disabled={!loading} onCheckedChange={(on) => void setToolLoading(on)} aria-label="Load tools when needed" />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Always-allowed tools">
        {keys?.length ? (
          keys.map((k) => (
            <SettingRow key={k} title={<code className="block truncate font-normal">{k}</code>}>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await api('/tool-allow', 'DELETE', { key: k }).catch((e: Error) => showError(e.message));
                  void load();
                }}
              >
                Remove
              </Button>
            </SettingRow>
          ))
        ) : (
          <SettingRow title={<span className="font-normal text-muted-foreground">No tools yet</span>} help="Tools you mark “Always allow” run right away when the AI calls them, and are listed here to take back." />
        )}
      </SettingGroup>
    </div>
  );
}
