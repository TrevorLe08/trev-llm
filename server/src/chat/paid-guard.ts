import { z } from 'zod';
import { get, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { defaultCategory } from '../core/location.ts';
import type { UseKind } from '../core/usage.ts';

export const PaidGuardSchema = z.object({
  unrestricted: z.boolean(),
  manualOnly: z.boolean(),
  dailyTokenLimit: z.number().int().min(0).max(1_000_000_000),
  agentDefaultMaxSteps: z.number().int().min(0).max(100),
  agentDefaultMaxTokens: z.number().int().min(0).max(10_000_000),
  largePromptThreshold: z.number().int().min(0).max(10_000_000),
  burstPerMinute: z.number().int().min(0).max(500),
  consecutiveToolErrors: z.number().int().min(0).max(50),
});

export type PaidGuard = z.infer<typeof PaidGuardSchema>;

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

type ProviderLike = Pick<ProviderRow, 'kind' | 'base_url' | 'location' | 'category'>;

/** Returns whether a provider belongs to the commercial Paid API category. */
export function isPaidProvider(p: ProviderLike): boolean {
  const category = p.category || defaultCategory(p.kind, p.base_url, p.location);
  return category === 'paid';
}

/** Parses saved guard JSON safely, falling back to `DEFAULT_PAID_GUARD` for missing or invalid fields. */
export function parseGuard(json: string | null | undefined): PaidGuard {
  if (!json) return { ...DEFAULT_PAID_GUARD };
  try {
    const raw = JSON.parse(json) as unknown;
    const parsed = PaidGuardSchema.partial().safeParse(raw);
    return parsed.success ? { ...DEFAULT_PAID_GUARD, ...parsed.data } : { ...DEFAULT_PAID_GUARD };
  } catch {
    return { ...DEFAULT_PAID_GUARD };
  }
}

/** Returns the effective Paid guard configuration for `p`, or `null` for non-paid providers. */
export function guardOf(p: ProviderLike & Pick<ProviderRow, 'guard_json'>): PaidGuard | null {
  return isPaidProvider(p) ? parseGuard(p.guard_json) : null;
}

/** Merges a partial guard update onto existing JSON and returns serialized storage JSON. */
export function serializeGuard(patch: Partial<PaidGuard>, prevJson?: string | null): string {
  return JSON.stringify({ ...parseGuard(prevJson), ...patch });
}

/** Sums billable tokens (`max(0, input - cached) + output`) logged today since local midnight for a provider. */
export function dailyBillableTokens(providerId: string, now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const row = get<{ used: number }>(
    'SELECT COALESCE(SUM(MAX(0, input - cached) + output), 0) AS used FROM usage_log WHERE provider_id = ? AND at >= ?',
    providerId,
    midnight,
  );
  return row?.used ?? 0;
}

/** Returns today's quota usage summary for a Paid provider, or `null` for non-paid providers. */
export function dailyUsageOf(
  p: Pick<ProviderRow, 'id'> & ProviderLike & Pick<ProviderRow, 'guard_json'>,
  now = new Date(),
): { used: number; limit: number; ratio: number } | null {
  const g = guardOf(p);
  if (!g) return null;
  const used = dailyBillableTokens(p.id, now);
  const limit = g.unrestricted ? 0 : g.dailyTokenLimit;
  return { used, limit, ratio: limit > 0 ? used / limit : 0 };
}

const allowOnceUntil = new Map<string, number>();
const activeBypassScope = new Map<string, { scope: string; exp: number }>();
const burstWindow = new Map<string, number[]>();

/** Grants a single-use bypass past daily quota for `providerId`, expiring after `ttlMs`. */
export function grantAllowOnce(providerId: string, ttlMs = 120_000): void {
  allowOnceUntil.set(providerId, Date.now() + ttlMs);
}

/** Checks whether an unexpired allow-once token is currently held for `providerId`. */
export function hasAllowOnce(providerId: string, nowMs = Date.now()): boolean {
  const exp = allowOnceUntil.get(providerId);
  if (!exp) return false;
  if (exp < nowMs) {
    allowOnceUntil.delete(providerId);
    return false;
  }
  return true;
}

/** Consumes an active allow-once bypass for `providerId`, returning true if one was valid. */
export function consumeAllowOnce(providerId: string, nowMs = Date.now()): boolean {
  if (!hasAllowOnce(providerId, nowMs)) return false;
  allowOnceUntil.delete(providerId);
  return true;
}

/** Clears in-memory Paid guard state (used by unit tests). */
export function resetPaidGuardState(): void {
  allowOnceUntil.clear();
  activeBypassScope.clear();
  burstWindow.clear();
}

const BACKGROUND_KINDS = new Set<UseKind>(['title', 'summary', 'search', 'compact', 'embed', 'decision']);

export interface PaidCheckOptions {
  kind: UseKind;
  conversationId?: string | null;
  isAuto?: boolean;
  isExplicit?: boolean;
  estimatedTokens?: number;
  confirmLargePrompt?: boolean;
  consumeBypass?: boolean;
  peekBypass?: boolean;
  bypassScope?: string;
  recordBurst?: boolean;
  now?: Date;
}

/** Enforces Paid API protections (`manualOnly`, daily token quota, large-prompt threshold, and per-minute burst limit) before a call runs. */
export function checkPaidRequest(provider: ProviderRow, opts: PaidCheckOptions): { warning?: string } {
  // the saved limits, not the row a long run loaded at its start: a limit raised mid-run takes effect at its next request
  const saved = get<Pick<ProviderRow, 'guard_json'>>('SELECT guard_json FROM providers WHERE id = ?', provider.id);
  const g = guardOf(saved ? { ...provider, guard_json: saved.guard_json } : provider);
  if (!g || g.unrestricted) return {};

  if (g.manualOnly) {
    if (opts.isAuto) {
      throw new HttpError(
        400,
        `Auto model selection is disabled for Paid provider "${provider.name}". Pick a specific model, or turn off "Manual pick only" in Settings → Providers.`,
        { code: 'PAID_MANUAL_ONLY', providerId: provider.id },
      );
    }
    if (!opts.isExplicit && BACKGROUND_KINDS.has(opts.kind)) {
      throw new HttpError(
        400,
        `Background task (${opts.kind}) blocked for Paid provider "${provider.name}" (Manual pick only).`,
        { code: 'PAID_MANUAL_ONLY', providerId: provider.id },
      );
    }
  }

  if (
    g.largePromptThreshold > 0 &&
    opts.kind !== 'test' &&
    !opts.confirmLargePrompt &&
    typeof opts.estimatedTokens === 'number' &&
    opts.estimatedTokens > g.largePromptThreshold
  ) {
    throw new HttpError(
      400,
      `Prompt (~${Math.round(opts.estimatedTokens).toLocaleString('en')} tokens) exceeds the large-prompt threshold for Paid provider "${provider.name}" (${g.largePromptThreshold.toLocaleString('en')} tokens). Confirm sending or adjust limits in Settings → Providers.`,
      {
        code: 'PAID_LARGE_PROMPT',
        providerId: provider.id,
        providerName: provider.name,
        estimatedTokens: Math.round(opts.estimatedTokens),
        threshold: g.largePromptThreshold,
      },
    );
  }

  let warning: string | undefined;
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();

  if (g.dailyTokenLimit > 0 && opts.kind !== 'test') {
    const used = dailyBillableTokens(provider.id, now);
    if (used >= g.dailyTokenLimit) {
      const scoped = opts.bypassScope ? activeBypassScope.get(provider.id) : undefined;
      const scopeActive = !!scoped && scoped.scope === opts.bypassScope && scoped.exp >= nowMs;
      if (opts.consumeBypass && scopeActive) {
        // already allowed once for this logical job/reply
      } else if (opts.consumeBypass && consumeAllowOnce(provider.id, nowMs)) {
        if (opts.bypassScope) activeBypassScope.set(provider.id, { scope: opts.bypassScope, exp: nowMs + 10 * 60_000 });
        warning = `Allowed once past daily quota for ${provider.name} (${used.toLocaleString('en')} / ${g.dailyTokenLimit.toLocaleString('en')} tokens today).`;
      } else if (!(opts.peekBypass && (hasAllowOnce(provider.id, nowMs) || scopeActive))) {
        throw new HttpError(
          429,
          `Daily token limit reached for Paid provider "${provider.name}" (${used.toLocaleString('en')} / ${g.dailyTokenLimit.toLocaleString('en')} tokens today). Allow once or adjust limits in Settings → Providers.`,
          {
            code: 'PAID_DAILY_QUOTA',
            providerId: provider.id,
            providerName: provider.name,
            used,
            limit: g.dailyTokenLimit,
          },
        );
      }
    } else if (used >= g.dailyTokenLimit * 0.8) {
      warning = `${provider.name}: ${Math.round((used / g.dailyTokenLimit) * 100)}% of daily token quota used (${used.toLocaleString('en')} / ${g.dailyTokenLimit.toLocaleString('en')}).`;
    }
  }

  if (opts.recordBurst && g.burstPerMinute > 0 && opts.kind !== 'test') {
    const cutoff = nowMs - 60_000;
    if (burstWindow.size > 0) {
      for (const [k, ts] of burstWindow) {
        if ((ts.at(-1) ?? 0) <= cutoff) burstWindow.delete(k);
      }
    }
    const key = `${provider.id}:${opts.conversationId || opts.kind}`;
    const recent = (burstWindow.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= g.burstPerMinute) {
      burstWindow.set(key, recent);
      throw new HttpError(
        429,
        `Paid API burst guard stopped "${provider.name}": ${recent.length} requests in the last 60s (limit ${g.burstPerMinute}/min). Wait a moment or adjust limits in Settings → Providers.`,
        {
          code: 'PAID_BURST_GUARD',
          providerId: provider.id,
          count: recent.length,
          limit: g.burstPerMinute,
        },
      );
    }
    recent.push(nowMs);
    burstWindow.set(key, recent);
  }

  return warning ? { warning } : {};
}
