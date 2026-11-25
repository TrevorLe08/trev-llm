import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../core/db.ts';
import type { ToolCall } from '../tools/index.ts';

// The plans agents showed for an OK (ask_user's "plan"), kept as Markdown files: DATA_DIR/plans/<chat>/<call id>.md.
// They are temporary: Settings → Storage → Clean up deletes them (core/cleanup.ts), and the app then says so.
export const PLANS_DIR = path.join(DATA_DIR, 'plans');
const fileOf = (conversationId: string, callId: string) => (/^[\w-]+$/.test(callId) ? path.join(PLANS_DIR, conversationId, `${callId}.md`) : null);

export function savePlan(conversationId: string, call: ToolCall) {
  try {
    const plan: unknown = JSON.parse(call.args).plan;
    const file = fileOf(conversationId, call.id);
    if (typeof plan !== 'string' || !plan.trim() || !file) return;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, plan.trim() + '\n');
  } catch {
    // bad JSON from the model, or a disk error: the plan still shows in the chat from the call itself
  }
}

// null: never saved, or cleaned up since
export function readPlan(conversationId: string, callId: string): string | null {
  const file = fileOf(conversationId, callId);
  try {
    return file && readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
