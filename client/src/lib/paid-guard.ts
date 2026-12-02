import type { PaidGuard, Provider } from '@/types.ts';

export const DEFAULT_PAID_GUARD: PaidGuard = {
  unrestricted: false,
  manualOnly: true,
  dailyTokenLimit: 500_000,
  agentDefaultMaxSteps: 25,
  agentDefaultMaxTokens: 300_000,
  largePromptThreshold: 80_000,
  burstPerMinute: 12,
  consecutiveToolErrors: 4,
};

/** Returns short human-readable labels for individual Paid protections currently turned off. */
export function guardDisabledReasons(g: PaidGuard): string[] {
  if (g.unrestricted) return ['All guardrails off (Unrestricted)'];
  const reasons: string[] = [];
  if (!g.manualOnly) reasons.push('Auto/background allowed');
  if (!g.dailyTokenLimit) reasons.push('Daily quota off');
  if (!g.agentDefaultMaxSteps && !g.agentDefaultMaxTokens) reasons.push('Agent default caps off');
  else if (!g.agentDefaultMaxSteps) reasons.push('Agent step cap off');
  else if (!g.agentDefaultMaxTokens) reasons.push('Agent token cap off');
  if (!g.largePromptThreshold) reasons.push('Large-prompt check off');
  if (!g.burstPerMinute && !g.consecutiveToolErrors) reasons.push('Loop/burst guard off');
  else if (!g.burstPerMinute) reasons.push('Burst guard off');
  else if (!g.consecutiveToolErrors) reasons.push('Tool-error loop guard off');
  return reasons;
}

/** Summarizes Paid API protection level for badges and composer warnings. */
export function paidGuardStatus(p?: Pick<Provider, 'category' | 'guard'>): 'none' | 'protected' | 'reduced' | 'unrestricted' {
  if (!p || p.category !== 'paid' || !p.guard) return 'none';
  if (p.guard.unrestricted) return 'unrestricted';
  return guardDisabledReasons(p.guard).length > 0 ? 'reduced' : 'protected';
}

/** Compact token formatting for quota meters and alerts. */
export function formatTokenCount(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 1000) return v.toLocaleString('en');
  if (v < 1_000_000) return `${+(v / 1000).toFixed(1)}K`;
  return `${+(v / 1_000_000).toFixed(2)}M`;
}

export interface DailyQuotaProgress {
  used: number;
  limit: number;
  remaining: number;
  usedRatio: number;
  remainingPct: number;
  usedPct: number;
  state: 'ok' | 'warn' | 'exhausted';
}

/** Computes remaining daily token quota and status from used/limit counters. */
export function dailyQuotaRemaining(used: number, limit: number): DailyQuotaProgress {
  const safeUsed = Number.isFinite(used) && used > 0 ? Math.round(used) : 0;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.round(limit) : 0;
  const remaining = Math.max(0, safeLimit - safeUsed);
  const usedRatio = safeLimit > 0 ? safeUsed / safeLimit : 0;
  const remainingPct = safeLimit > 0 ? Math.max(0, Math.min(100, Math.round((remaining / safeLimit) * 100))) : 0;
  const usedPct = safeLimit > 0 ? Math.max(0, Math.min(100, Math.round(usedRatio * 100))) : 0;
  const state: DailyQuotaProgress['state'] =
    safeLimit > 0 && remaining === 0 ? 'exhausted' : usedRatio >= 0.8 ? 'warn' : 'ok';
  return { used: safeUsed, limit: safeLimit, remaining, usedRatio, remainingPct, usedPct, state };
}
