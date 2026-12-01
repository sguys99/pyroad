import { z } from 'zod';

/**
 * 참여코드 형식 (P14-14). 대문자 8자, 헷갈리는 0·O·1·I·L 제외 — SQL `access_codes_code_format`(00064)과 같은 규칙.
 * 입력·바로가기 링크·관리자 화면(P14-15·16·17)이 함께 쓴다. 클라이언트에서도 import 가능(비밀 없음)
 */
export const ACCESS_CODE_RE = /^[A-HJKMNP-Z2-9]{8}$/;

/** 공백·하이픈 제거 + 대문자 (SQL `redeem_access_code`와 같은 정규화). 형식이 틀리면 null */
export function normalizeAccessCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return ACCESS_CODE_RE.test(code) ? code : null;
}

/** 화면 표시 `XXXX-XXXX`. 정규화한 코드에만 */
export function formatAccessCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * 입력 중 글자 → 화면 값 (잠금 시트·설정, P14-15). 영문·숫자만 대문자로 8자까지, 5번째 글자부터 `XXXX-XXXX` 하이픈을 붙임.
 * 4글자일 땐 하이픈을 붙이지 않아 지우기(Backspace)가 걸리지 않는다. 형식 검사는 제출 때 `normalizeAccessCode`
 */
export function formatAccessCodeInput(raw: string): string {
  const c = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

/** §12-Q104 ① 코드 바로가기 링크(`/redeem`, P14-16 화면). 화면은 코드를 채워 두기만 하고 자동 제출하지 않음 */
export function redeemPath(code: string): string {
  return `/redeem?code=${formatAccessCode(code)}`;
}

/** API 본문 `{ code }`. 아주 긴 값은 정규화 전에 자름(형식 오류로) */
export const redeemBodySchema = z.object({
  code: z
    .string()
    .max(32)
    .transform((raw, ctx) => {
      const code = normalizeAccessCode(raw);
      if (!code) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'format' });
        return z.NEVER;
      }
      return code;
    }),
});

/** `POST /api/access-pass/redeem` 결과 (P14-14). ok 말고는 아이용 문구와 함께 */
export type RedeemResult =
  | 'ok'
  | 'invalid'
  | 'expired'
  | 'used_up'
  | 'already_used'
  | 'rate_limited'
  | 'server';

export const REDEEM_MESSAGES: Record<Exclude<RedeemResult, 'ok'>, string> = {
  invalid: '코드를 다시 확인해 볼까요?',
  expired: '입력 기간이 지난 코드예요',
  used_up: '이 코드는 다 쓰였어요',
  already_used: '체험은 한 번만 할 수 있어요',
  rate_limited: '잠깐 쉬었다가 다시 해 볼까요?',
  server: '앗, 지금은 확인하지 못했어요. 잠시 뒤에 다시 해 볼까요?',
};
