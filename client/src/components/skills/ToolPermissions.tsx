import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import { queryClient, skillsQuery, toolAllowQuery } from '@/api/queries.ts';
import type { Skill, SkillScope } from '@/types.ts';
import { Button } from '@/components/ui/button';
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
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-medium">Always-allowed tools</h2>
        <p className="text-sm text-muted-foreground">Tools you marked "Always allow" run right away when the AI calls them. Remove one to be asked again.</p>
      </div>
      {keys?.length ? (
        <ul className="space-y-1">
          {keys.map((k) => (
            <li key={k} className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm">
              <code className="min-w-0 flex-1 truncate">{k}</code>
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
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No tools yet.</p>
      )}
    </section>
  );
}
