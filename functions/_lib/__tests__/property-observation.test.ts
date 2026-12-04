import { describe, it, expect, vi, afterEach } from 'vitest';

describe('property-observation built_year validation', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
  });

  it('accepts post-1975 built_year even when module initialized at epoch 0 (Cloudflare Workers isolate startup)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0); // 1970-01-01T00:00:00.000Z during top-level module evaluation
    const { validateObservation } = await import('../property-observation');

    vi.setSystemTime(new Date('2026-12-04T02:45:00Z'));
    for (const yr of [1978, 1987, 1990, 2026]) {
      const v = validateObservation({
        operationId: `op-test-${yr}`,
        recordKey: `suumo:nc_${yr}`,
        agent: 'antigravity',
        sourceUrl: 'https://suumo.jp/chukoikkodate/saitama/sc_fujimino/nc_21309935/',
        observedAt: '2026-12-04T11:45:00+09:00',
        expectedRowHash: '',
        patch: {
          name: 'テスト戸建',
          address: '埼玉県ふじみ野市上福岡',
          pref: '埼玉県',
          price_man: 498,
          built_year: yr,
        },
      });
      expect(v.patch.built_year).toBe(yr);
    }

    expect(() =>
      validateObservation({
        operationId: 'op-test-bad-low',
        recordKey: 'suumo:nc_bad1',
        agent: 'antigravity',
        sourceUrl: 'https://suumo.jp/chukoikkodate/saitama/sc_fujimino/nc_21309935/',
        observedAt: '2026-12-04T11:45:00+09:00',
        expectedRowHash: '',
        patch: { name: 'テスト', address: '埼玉県', price_man: 100, built_year: 1799 },
      }),
    ).toThrow('invalid_number');

    expect(() =>
      validateObservation({
        operationId: 'op-test-bad-high',
        recordKey: 'suumo:nc_bad2',
        agent: 'antigravity',
        sourceUrl: 'https://suumo.jp/chukoikkodate/saitama/sc_fujimino/nc_21309935/',
        observedAt: '2026-12-04T11:45:00+09:00',
        expectedRowHash: '',
        patch: { name: 'テスト', address: '埼玉県', price_man: 100, built_year: 2100 },
      }),
    ).toThrow('invalid_number');
  });
});
