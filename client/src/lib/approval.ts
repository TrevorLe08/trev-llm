import type { AgentOptions } from '../types.ts';

export type ApprovalMode = AgentOptions['approval'];

export interface ApprovalMeta {
  id: ApprovalMode;
  short: string;
  title: string;
  description: string;
  badge?: string;
  danger?: boolean;
}

// The three approval levels an agent run supports (server/src/agent/tools.ts AgentOptions).
export const APPROVAL_MODES: readonly ApprovalMeta[] = [
  {
    id: 'ask',
    short: 'Ask',
    title: 'Ask before each change',
    description: 'You approve every change (files, notes, sources) and every command.',
    badge: 'Default',
  },
  {
    id: 'edits',
    short: 'Auto edits',
    title: 'Ask only for commands',
    description: 'It changes files and notes and tries its pages in the browser without asking; you approve each command and Studio item.',
  },
  {
    id: 'all',
    short: 'Never ask',
    title: 'Never ask',
    description: 'It changes files and runs commands without asking. Use only in trusted folders.',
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
