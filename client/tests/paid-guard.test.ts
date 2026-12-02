import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PAID_GUARD, dailyQuotaRemaining, guardDisabledReasons, paidGuardStatus } from '../src/lib/paid-guard.ts';

test('guardDisabledReasons lists turned-off protections cleanly', () => {
  assert.deepEqual(guardDisabledReasons(DEFAULT_PAID_GUARD), []);
  assert.deepEqual(guardDisabledReasons({ ...DEFAULT_PAID_GUARD, unrestricted: true }), ['All guardrails off (Unrestricted)']);
  assert.deepEqual(
    guardDisabledReasons({
      ...DEFAULT_PAID_GUARD,
      manualOnly: false,
      dailyTokenLimit: 0,
      agentDefaultMaxSteps: 0,
      agentDefaultMaxTokens: 0,
      largePromptThreshold: 0,
      burstPerMinute: 0,
      consecutiveToolErrors: 0,
    }),
    ['Auto/background allowed', 'Daily quota off', 'Agent default caps off', 'Large-prompt check off', 'Loop/burst guard off'],
  );

  // Turning off any single protection individually must still reduce status and report a reason.
  for (const [patch, expected] of [
    [{ manualOnly: false }, 'Auto/background allowed'],
    [{ dailyTokenLimit: 0 }, 'Daily quota off'],
    [{ agentDefaultMaxSteps: 0 }, 'Agent step cap off'],
    [{ agentDefaultMaxTokens: 0 }, 'Agent token cap off'],
    [{ largePromptThreshold: 0 }, 'Large-prompt check off'],
    [{ burstPerMinute: 0 }, 'Burst guard off'],
    [{ consecutiveToolErrors: 0 }, 'Tool-error loop guard off'],
  ] as const) {
    const g = { ...DEFAULT_PAID_GUARD, ...patch };
    assert.deepEqual(guardDisabledReasons(g), [expected]);
    assert.equal(paidGuardStatus({ category: 'paid', guard: g }), 'reduced');
  }
});

test('paidGuardStatus differentiates non-paid, protected, reduced, and unrestricted providers', () => {
  assert.equal(paidGuardStatus(undefined), 'none');
  assert.equal(paidGuardStatus({ category: 'cloud', guard: null }), 'none');
  assert.equal(paidGuardStatus({ category: 'paid', guard: DEFAULT_PAID_GUARD }), 'protected');
  assert.equal(paidGuardStatus({ category: 'paid', guard: { ...DEFAULT_PAID_GUARD, dailyTokenLimit: 0 } }), 'reduced');
  assert.equal(paidGuardStatus({ category: 'paid', guard: { ...DEFAULT_PAID_GUARD, unrestricted: true } }), 'unrestricted');
});

test('dailyQuotaRemaining calculates remaining tokens, percentages, and warning states', () => {
  assert.deepEqual(dailyQuotaRemaining(0, 500_000), {
    used: 0,
    limit: 500_000,
    remaining: 500_000,
    usedRatio: 0,
    remainingPct: 100,
    usedPct: 0,
    state: 'ok',
  });

  assert.deepEqual(dailyQuotaRemaining(400_000, 500_000), {
    used: 400_000,
    limit: 500_000,
    remaining: 100_000,
    usedRatio: 0.8,
    remainingPct: 20,
    usedPct: 80,
    state: 'warn',
  });

  assert.deepEqual(dailyQuotaRemaining(600_000, 500_000), {
    used: 600_000,
    limit: 500_000,
    remaining: 0,
    usedRatio: 1.2,
    remainingPct: 0,
    usedPct: 100,
    state: 'exhausted',
  });

  assert.deepEqual(dailyQuotaRemaining(-50, Number.NaN), {
    used: 0,
    limit: 0,
    remaining: 0,
    usedRatio: 0,
    remainingPct: 0,
    usedPct: 0,
    state: 'ok',
  });
});
