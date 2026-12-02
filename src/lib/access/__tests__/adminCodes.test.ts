import { describe, expect, it } from 'vitest';

import {
  ACCESS_CODE_ALPHABET,
  codeNotice,
  generateAccessCode,
  issueCodeSchema,
  redeemUntilOf,
} from '../adminCodes';
import { ACCESS_CODE_RE } from '../codeFormat';

describe('generateAccessCode (P14-17)', () => {
  it('허용 문자 31자 = SQL CHECK 와 같은 집합', () => {
    expect(ACCESS_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(ACCESS_CODE_ALPHABET).size).toBe(31);
    for (const ch of ACCESS_CODE_ALPHABET)
      expect(/[A-HJKMNP-Z2-9]/.test(ch)).toBe(true);
  });

  it('8자·형식 통과, 문자 분포가 대략 고름', () => {
    const counts = new Map<string, number>();
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const code = generateAccessCode();
      expect(code).toMatch(ACCESS_CODE_RE);
      for (const ch of code) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    expect(counts.size).toBe(31);
    const mean = (N * 8) / 31; // ≈ 1032
    for (const n of counts.values()) {
      expect(n).toBeGreaterThan(mean * 0.8);
      expect(n).toBeLessThan(mean * 1.2);
    }
  });

  it('248 이상 바이트는 버림 (치우침 없음)', () => {
    let call = 0;
    const fill = (b: Uint8Array) => {
      // 첫 번째 묶음은 모두 버릴 값, 다음은 0 → 모두 첫 글자
      b.fill(call++ === 0 ? 250 : 0);
      return b;
    };
    expect(generateAccessCode(fill)).toBe('AAAAAAAA');
    expect(call).toBe(2);
  });
});

describe('issueCodeSchema (P14-17)', () => {
  const today = '2026-12-01';
  const ok = {
    label: ' OO맘카페 12월 ',
    maxRedemptions: 30,
    redeemUntil: '2026-12-31',
  };
  const parse = (v: unknown) => issueCodeSchema(today).safeParse(v);

  it('정상: 라벨 다듬기, 일수 기본 14', () => {
    const r = parse(ok);
    expect(r.success && r.data).toEqual({
      label: 'OO맘카페 12월',
      maxRedemptions: 30,
      durationDays: 14,
      redeemUntil: '2026-12-31',
    });
  });

  it.each([
    ['빈 라벨', { label: '  ' }],
    ['라벨 61자', { label: 'a'.repeat(61) }],
    ['인원 0', { maxRedemptions: 0 }],
    ['인원 10001', { maxRedemptions: 10001 }],
    ['인원 소수', { maxRedemptions: 1.5 }],
    ['인원 글자', { maxRedemptions: '30' }],
    ['일수 0', { durationDays: 0 }],
    ['일수 366', { durationDays: 366 }],
    ['지난 날', { redeemUntil: '2026-11-30' }],
    ['1년 넘게 뒤', { redeemUntil: '2027-12-03' }],
    ['없는 날', { redeemUntil: '2027-02-30' }],
    ['형식', { redeemUntil: '2026/12/31' }],
  ])('거절: %s', (_, patch) => {
    expect(parse({ ...ok, ...patch }).success).toBe(false);
  });

  it('경계: 오늘 마감·인원 10000·일수 365 는 받음', () => {
    expect(
      parse({
        ...ok,
        redeemUntil: today,
        maxRedemptions: 10000,
        durationDays: 365,
      }).success,
    ).toBe(true);
  });
});

describe('redeemUntilOf · codeNotice (P14-17)', () => {
  it('KST 날짜 → 그날 23:59:59 KST', () => {
    expect(redeemUntilOf('2026-12-31')).toBe('2026-12-31T14:59:59.000Z');
  });

  it('안내 문구: 존댓말·코드·마감·일수 + 바로가기 절대 주소', () => {
    const text = codeNotice(
      {
        code: 'ABCDEFGH',
        redeem_until: redeemUntilOf('2026-12-31'),
        duration_days: 14,
      },
      'https://example.test',
    );
    expect(text).toBe(
      '파이로드(https://example.test)에서 가입한 뒤 아래 링크를 누르거나, 설정 > 이용권에 코드 ABCD-EFGH를 넣어 주세요. (마감 12월 31일, 14일 체험)\n' +
        'https://example.test/redeem?code=ABCD-EFGH',
    );
  });
});
