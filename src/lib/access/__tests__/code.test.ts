import { describe, expect, it } from 'vitest';
import {
  formatAccessCodeInput,
  formatAccessCode,
  normalizeAccessCode,
  redeemBodySchema,
  redeemPath,
} from '../code';

describe('참여코드 형식 (P14-14)', () => {
  it('공백·하이픈 제거 + 대문자', () => {
    expect(normalizeAccessCode(' abcd-efgh ')).toBe('ABCDEFGH');
    expect(normalizeAccessCode('ab cd\tef-gh')).toBe('ABCDEFGH');
    expect(normalizeAccessCode('PY7K-M2QR')).toBe('PY7KM2QR');
  });

  it('8자가 아니거나 0·O·1·I·L 이 있으면 null', () => {
    for (const bad of [
      'ABCDEFG',
      'ABCDEFGHJ',
      'ABCDEFG0',
      'ABCDEFGO',
      'ABCDEFG1',
      'ABCDEFGI',
      'ABCDEFGL',
      'ABCD_EFG',
      '',
    ]) {
      expect(normalizeAccessCode(bad)).toBeNull();
    }
  });

  it('표시는 XXXX-XXXX, 바로가기 링크(§12-Q104 ①)', () => {
    expect(formatAccessCode('ABCDEFGH')).toBe('ABCD-EFGH');
    expect(redeemPath('ABCDEFGH')).toBe('/redeem?code=ABCD-EFGH');
  });

  it('본문 스키마: 정규화한 코드, 형식·타입·길이 오류는 실패', () => {
    expect(redeemBodySchema.safeParse({ code: 'abcd-efgh' }).data).toEqual({
      code: 'ABCDEFGH',
    });
    expect(redeemBodySchema.safeParse({ code: 'ABCDEFG0' }).success).toBe(
      false,
    );
    expect(redeemBodySchema.safeParse({ code: 12345678 }).success).toBe(false);
    expect(
      redeemBodySchema.safeParse({ code: `ABCDEFGH${' '.repeat(40)}` }).success,
    ).toBe(false);
    expect(redeemBodySchema.safeParse(null).success).toBe(false);
  });
});

describe('입력 중 자동 하이픈 (P14-15)', () => {
  it.each([
    ['', ''],
    ['abcd', 'ABCD'],
    ['abcde', 'ABCD-E'],
    ['ab cd-ef gh', 'ABCD-EFGH'],
    ['ABCD-EFGH-XYZ', 'ABCD-EFGH'],
    ['가a!b', 'AB'],
  ])('%j → %j', (raw, shown) => {
    expect(formatAccessCodeInput(raw)).toBe(shown);
  });

  it('4글자에서 지우면 하이픈이 다시 생기지 않음', () => {
    expect(formatAccessCodeInput('ABCD-'.slice(0, -1))).toBe('ABCD');
  });
});

describe('/redeem 코드 채우기 (P14-16, §12-Q104 ①)', () => {
  it('정규화해 XXXX-XXXX, 없으면 빈 값, 틀리면 null', async () => {
    const { redeemInitialCode } = await import('../codeFormat');
    expect(redeemInitialCode('py7km2qr')).toBe('PY7K-M2QR');
    expect(redeemInitialCode(' PY7K-M2QR ')).toBe('PY7K-M2QR');
    expect(redeemInitialCode(['ABCD-EFGH', 'ZZZZ-ZZZZ'])).toBe('ABCD-EFGH');
    expect(redeemInitialCode(undefined)).toBe('');
    expect(redeemInitialCode('')).toBe('');
    expect(redeemInitialCode('ABCD-EFG0')).toBeNull();
    expect(redeemInitialCode(`ABCDEFGH${'x'.repeat(100)}`)).toBeNull();
  });
});
