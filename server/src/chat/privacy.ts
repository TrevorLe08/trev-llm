import { get, type ConversationRow, type ProjectRow, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { getSetting, setSetting } from '../core/settings.ts';

// "Local only mode": nothing is sent to cloud providers, app-wide.
export const localOnlyMode = () => getSetting('local_only') === '1';
export const setLocalOnlyMode = (on: boolean) => setSetting('local_only', on ? '1' : null);

// The one gate every request to a model passes: a cloud provider is refused while the app is in local-only mode,
// or for a chat in a local-only project. The client greys these out too; this is what actually stops it.
export function assertMayUse(provider: ProviderRow, conv?: Pick<ConversationRow, 'project_id'>) {
  if (provider.location !== 'cloud') return;
  if (localOnlyMode()) throw new HttpError(400, `Local only mode is on: ${provider.name} is a cloud provider. Use a local model, or turn the mode off in Settings → Privacy.`);
  const project = conv?.project_id ? get<ProjectRow>('SELECT * FROM projects WHERE id = ?', conv.project_id) : undefined;
  if (project?.local_only) throw new HttpError(400, `Trev "${project.name}" is local only: ${provider.name} is a cloud provider. Pick a local model.`);
}

/**
 * True when a conversation's active provider runs locally (`kind === 'llamacpp'` or `location === 'local'`).
 * Looks up the live DB row by `conv.id` first so mid-reply provider switches take effect immediately.
 */
export function isLocalConversation(conv?: Pick<ConversationRow, 'id'> & { provider_id?: string | null }): boolean {
  if (!conv) return false;
  const providerId =
    (conv.id ? get<Pick<ConversationRow, 'provider_id'>>('SELECT provider_id FROM conversations WHERE id = ?', conv.id)?.provider_id : undefined) ??
    conv.provider_id;
  if (!providerId) return false;
  const p = get<Pick<ProviderRow, 'kind' | 'location'>>('SELECT kind, location FROM providers WHERE id = ?', providerId);
  return !!p && (p.kind === 'llamacpp' || p.location === 'local');
}

/**
 * True when an automatic helper model (`provider`) may run for `conv`.
 * Local helper models (`kind === 'llamacpp'` or `location !== 'cloud'`) are always allowed by this check;
 * cloud helper models are skipped whenever `conv` itself runs on a local provider.
 */
export function mayUseHelper(
  provider: Pick<ProviderRow, 'kind' | 'location'>,
  conv?: Pick<ConversationRow, 'id'> & { provider_id?: string | null },
): boolean {
  if (provider.kind === 'llamacpp' || provider.location !== 'cloud') return true;
  return !isLocalConversation(conv);
}
