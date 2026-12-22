import type { AgentOptions } from '../types.ts';

export type ApprovalMode = AgentOptions['approval'];

export interface ApprovalMeta {
  id: ApprovalMode;
  short: string;
  title: string;
  description: string; // one line, in the menu
  detail: string; // in Settings → Tool permissions
  badge?: string;
  danger?: boolean;
}

// The three approval levels an agent run supports (server/src/agent/tools.ts AgentOptions).
export const APPROVAL_MODES: readonly ApprovalMeta[] = [
  {
    id: 'ask',
    short: 'Ask',
    title: 'Ask before each change',
    description: 'Every change and every command',
    detail: 'You approve every change (files, notes, sources) and every command.',
    badge: 'Default',
  },
  {
    id: 'edits',
    short: 'Auto edits',
    title: 'Ask only for commands',
    description: 'Files change freely, commands ask',
    detail: 'It changes files and notes, and tries its pages in the browser, without asking. You approve each command and Studio item.',
  },
  {
    id: 'all',
    short: 'Never ask',
    title: 'Never ask',
    description: 'Only dangerous commands ask',
    detail: 'It changes files and runs commands without asking; only a command recognized as dangerous still asks. Use it in folders you trust.',
    danger: true,
  },
];

export const approvalMeta = (id?: ApprovalMode): ApprovalMeta => APPROVAL_MODES.find((m) => m.id === id) ?? APPROVAL_MODES[0];

// A chat's agent settings (conversation.agent_json); a broken or missing one reads as none.
export function agentSettings(agentJson?: string | null): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(agentJson || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function parseApproval(agentJson?: string | null): ApprovalMode {
  const a = agentSettings(agentJson).approval;
  return a === 'edits' || a === 'all' ? a : 'ask';
}
