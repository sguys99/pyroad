import { describe, expect, it } from 'vitest';
import { passStatusFrom } from '../status';
import { surveyOpen, WILLINGNESS_LABELS } from '../betaFeedbackServer';

// 2026-12-01 10:00 KST
const NOW = new Date('2026-12-01T01:00:00Z');
const row = (source: string, starts_at: string, ends_at: string) => ({
  source,
  starts_at,
  ends_at,
});
const open = (rows: ReturnType<typeof row>[]) =>
  surveyOpen(passStatusFrom(rows, NOW), rows, NOW);

describe('surveyOpen (P14-18: 체험 10일째부터·만료 뒤)', () => {
  it('체험 첫날을 1일째로: 9일째는 닫힘, 10일째부터 열림', () => {
    // 11-23 KST 오후에 시작 → 12-01 은 9일째
    expect(
      open([
        row('access_code', '2026-11-23T06:00:00Z', '2026-12-07T06:00:00Z'),
      ]),
    ).toBe(false);
    // 11-22 KST 밤 11시에 시작 → 12-01 은 10일째
    expect(
      open([
        row('access_code', '2026-11-22T14:00:00Z', '2026-12-06T14:00:00Z'),
      ]),
    ).toBe(true);
  });

  it('만료 뒤(체험·유예 모두) 열림, 받은 적 없으면 닫힘', () => {
    expect(
      open([
        row('access_code', '2026-11-10T00:00:00Z', '2026-11-24T00:00:00Z'),
      ]),
    ).toBe(true);
    expect(
      open([row('legacy', '2026-10-01T00:00:00Z', '2026-11-30T00:00:00Z')]),
    ).toBe(true);
    expect(open([])).toBe(false);
  });

  it('이용권(유예·구매)을 쓰는 중이면 닫힘', () => {
    expect(
      open([row('legacy', '2026-11-01T00:00:00Z', '2026-12-31T00:00:00Z')]),
    ).toBe(false);
  });
});

describe('WILLINGNESS_LABELS', () => {
  it('금액은 상품 값에서 (3개월·12개월)', () => {
    expect(WILLINGNESS_LABELS['3m']).toContain('29,000원');
    expect(WILLINGNESS_LABELS['12m']).toContain('79,000원');
  });
});
