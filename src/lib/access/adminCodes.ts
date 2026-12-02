import { z } from 'zod';

import { absoluteUrl } from '@/lib/seo/site';
import {
  addKstDays,
  formatKstDate,
  kstDayNumber,
  kstStartOfDay,
  kstToday,
} from '@/lib/time/kst';
import { formatAccessCode, redeemPath } from './codeFormat';

/**
 * 관리자 참여코드 발급·관리 (P14-17, `/admin/codes`·`/api/admin/codes`). 화면(클라이언트)도 한도·안내 문구를 함께 쓰므로 비밀·Node 전용 API 없음
 */

/** SQL `access_codes_code_format`(00064)의 허용 문자: 영문 23(I·L·O 제외) + 숫자 8(0·1 제외) = 31자 */
export const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const ISSUE_LIMITS = {
  labelMax: 60,
  maxRedemptions: { min: 1, max: 10000 },
  durationDays: { min: 1, max: 365, default: 14 },
  /** 입력 마감은 오늘 ~ 1년 뒤 (KST 날짜) */
  untilMaxDays: 366,
} as const;

/** 암호학적 난수로 8자. 31로 나눠떨어지는 248 미만 바이트만 써서 문자마다 확률이 같음 */
export function generateAccessCode(
  fill: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b),
): string {
  let code = '';
  while (code.length < 8) {
    for (const b of fill(new Uint8Array(16))) {
      if (b < 248 && code.length < 8)
        code += ACCESS_CODE_ALPHABET[b % ACCESS_CODE_ALPHABET.length];
    }
  }
  return code;
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** kst.ts 는 없는 날짜에 던지므로 zod refine 안에서 잡음 */
function isRealDate(key: string): boolean {
  try {
    kstDayNumber(key);
    return true;
  } catch {
    return false;
  }
}

/** 발급 본문. `today`(KST 날짜)는 요청 시각 기준 — 마감이 지난 날·1년 넘게 뒤·없는 날짜(2월 30일)는 거절 */
export function issueCodeSchema(today: string = kstToday()) {
  const { maxRedemptions: m, durationDays: d } = ISSUE_LIMITS;
  return z.object({
    label: z.string().trim().min(1).max(ISSUE_LIMITS.labelMax),
    maxRedemptions: z.number().int().min(m.min).max(m.max),
    durationDays: z.number().int().min(d.min).max(d.max).default(d.default),
    redeemUntil: z
      .string()
      .regex(DATE_KEY)
      .refine(isRealDate, 'date')
      .refine(
        (key) =>
          key >= today && key <= addKstDays(today, ISSUE_LIMITS.untilMaxDays),
        'range',
      ),
  });
}

export const toggleCodeSchema = z.object({
  id: z.string().uuid(),
  active: z.boolean(),
});

/** KST 날짜 → 그날 23:59:59 KST (DB `redeem_until`) */
export function redeemUntilOf(key: string): string {
  return new Date(
    kstStartOfDay(addKstDays(key, 1)).getTime() - 1000,
  ).toISOString();
}

/** 보호자에게 보내는 안내 문구 (§12-Q104 ①: 바로가기 절대 주소 포함). 보호자가 읽는 글이라 존댓말 */
export function codeNotice(
  c: { code: string; redeem_until: string; duration_days: number },
  base?: string,
): string {
  const site = absoluteUrl('/', base);
  const code = formatAccessCode(c.code);
  return [
    `파이로드(${site})에서 가입한 뒤 아래 링크를 누르거나, 설정 > 이용권에 코드 ${code}를 넣어 주세요. (마감 ${formatKstDate(c.redeem_until, 'monthDay')}, ${c.duration_days}일 체험)`,
    absoluteUrl(redeemPath(c.code), base),
  ].join('\n');
}
