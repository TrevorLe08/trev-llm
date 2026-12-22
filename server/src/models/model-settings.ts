import { all, get, run } from '../core/db.ts';

// System prompt + sampling params saved per model (edited on the Models tab of the provider), plus one row of defaults for every
// model ('*', '*'). A reply uses its model's own values over those defaults.
export const ALL = '*';

export interface SavedSettings {
  providerId: string;
  model: string;
  systemPrompt: string;
  params: Record<string, unknown>;
}

interface Row {
  provider_id: string;
  model: string;
  system_prompt: string;
  params_json: string;
}

const toSettings = (r: Row): SavedSettings => ({ providerId: r.provider_id, model: r.model, systemPrompt: r.system_prompt, params: JSON.parse(r.params_json) });

export const listSettings = () => all<Row>('SELECT * FROM model_settings').map(toSettings);

// Saving nothing (empty prompt, no params) removes the row, so the model falls back to the defaults.
export function saveSettings(providerId: string, model: string, systemPrompt: string, params: Record<string, unknown>) {
  if (!systemPrompt.trim() && !Object.keys(params).length) return void run('DELETE FROM model_settings WHERE provider_id = ? AND model = ?', providerId, model);
  run(
    'INSERT INTO model_settings (provider_id, model, system_prompt, params_json) VALUES (?, ?, ?, ?) ON CONFLICT (provider_id, model) DO UPDATE SET system_prompt = excluded.system_prompt, params_json = excluded.params_json',
    providerId, model, systemPrompt, JSON.stringify(params),
  );
}

const one = (providerId: string, model: string) => {
  const r = get<Row>('SELECT * FROM model_settings WHERE provider_id = ? AND model = ?', providerId, model);
  return r ? toSettings(r) : null;
};

// What a reply with this model uses: its own prompt if it has one, else the default; params merged over the defaults.
export function settingsFor(providerId: string, model: string) {
  const base = one(ALL, ALL);
  const own = one(providerId, model);
  return { systemPrompt: own?.systemPrompt.trim() || base?.systemPrompt || '', params: { ...base?.params, ...own?.params } };
}
