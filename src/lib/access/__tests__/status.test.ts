import { describe, expect, it } from 'vitest';
import { passStatusFrom } from '../status';

// 2026-12-01 10:00 KST
const NOW = new Date('2026-12-01T01:00:00Z');
const row = (source: string, starts_at: string, ends_at: string) => ({
  source,
  starts_at,
  ends_at,
});

describe('passStatusFrom (P14-14)', () => {
  it('행이 없거나 다 끝났으면 free', () => {
    expect(passStatusFrom([], NOW)).toEqual({
      kind: 'free',
      endsAt: null,
      daysLeft: null,
    });
    expect(
      passStatusFrom(
        [row('legacy', '2026-10-01T00:00:00Z', '2026-12-01T01:00:00Z')],
        NOW,
      ).kind,
    ).toBe('free');
  });

  it('아직 시작 안 한 이용권만 있으면 free (has_full_access 와 같게)', () => {
    expect(
      passStatusFrom(
        [row('purchase', '2026-12-02T00:00:00Z', '2027-03-02T00:00:00Z')],
        NOW,
      ).kind,
    ).toBe('free');
  });

  it('방금 시작한 이용권은 DB 시계가 몇 분 앞서도 유효로 봄 (P14-15, CLOCK_SKEW_MS)', () => {
    expect(
      passStatusFrom(
        [row('access_code', '2026-12-01T01:00:03Z', '2026-12-15T01:00:03Z')],
        NOW,
      ).kind,
    ).toBe('trial');
  });

  it('참여코드 체험: trial, 마지막 날(KST)이 1', () => {
    // 2026-12-15 00:00 KST 에 끝남 → 12-14 가 마지막 날 → 12-01~12-14 = 14일
    const s = passStatusFrom(
      [row('access_code', '2026-11-30T15:00:00Z', '2026-12-14T15:00:00Z')],
      NOW,
    );
    expect(s).toEqual({
      kind: 'trial',
      endsAt: '2026-12-14T15:00:00.000Z',
      daysLeft: 14,
    });
    expect(
      passStatusFrom(
        [row('access_code', '2026-11-30T15:00:00Z', '2026-12-14T15:00:00Z')],
        new Date('2026-12-14T14:59:00Z'),
      ).daysLeft,
    ).toBe(1);
  });

  it('이어 붙인 이용권: 가장 늦은 끝과 그 source', () => {
    const s = passStatusFrom(
      [
        row('legacy', '2026-11-01T00:00:00Z', '2026-12-05T00:00:00Z'),
        row('access_code', '2026-12-05T00:00:00Z', '2026-12-19T00:00:00Z'),
      ],
      NOW,
    );
    expect(s.kind).toBe('trial');
    expect(s.endsAt).toBe('2026-12-19T00:00:00.000Z');
    expect(
      passStatusFrom(
        [
          row('access_code', '2026-11-25T00:00:00Z', '2026-12-09T00:00:00Z'),
          row('purchase', '2026-12-09T00:00:00Z', '2027-03-09T00:00:00Z'),
        ],
        NOW,
      ).kind,
    ).toBe('pass');
  });
});
