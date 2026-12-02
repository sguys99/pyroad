import { z } from 'zod';

export * from './codeFormat';
import { normalizeAccessCode } from './codeFormat';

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
