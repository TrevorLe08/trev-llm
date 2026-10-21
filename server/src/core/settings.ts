import { get, run } from './db.ts';

// App-wide settings kept on the server (privacy switches, the app lock), one row per key.
export const getSetting = (key: string) => get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key)?.value;

export const setSetting = (key: string, value: string | null) =>
  value === null
    ? run('DELETE FROM app_settings WHERE key = ?', key)
    : run('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
